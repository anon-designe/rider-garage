package com.couriertrack.tracking.service

import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import androidx.core.app.ServiceCompat
import com.couriertrack.common.result.AppResult
import com.couriertrack.common.result.ErrorCode
import com.couriertrack.common.time.TimeProvider
import com.couriertrack.domain.model.ActiveSession
import com.couriertrack.domain.model.AutoTrackingStatus
import com.couriertrack.domain.model.DeliveryPlatform
import com.couriertrack.domain.model.WorkSignalSource
import com.couriertrack.domain.repository.AuthRepository
import com.couriertrack.domain.repository.SettingsRepository
import com.couriertrack.domain.repository.TrackingRepository
import com.couriertrack.domain.repository.TrackingStateRecorder
import com.couriertrack.tracking.R
import com.couriertrack.tracking.auto.AutoTrackingManager
import com.couriertrack.tracking.auto.ForegroundAppPoller
import com.couriertrack.tracking.auto.WorkAssessment
import com.couriertrack.tracking.auto.WorkDetector
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Automatic, work-triggered tracking for App-ID linked couriers.
 *
 * Responsibilities:
 * - Runs as a single sticky foreground service (location type) started from the visible app.
 *   In standby it only watches for Wolt/eFood work signals; it does not request location.
 * - When work is detected (Wolt/eFood in foreground, or the work app holds an ongoing
 *   notification, or posts a notification while recently opened) it opens a tracking session
 *   for the matching platform and starts GPS collection through [LocationCollector].
 * - When no signal has been seen for the idle grace window it ends the session, confirms it
 *   with the backend (retrying while offline) and returns to standby.
 * - When the profile is no longer linked / auto mode is disabled / the courier logs out it
 *   ends any active session and stops itself.
 */
@AndroidEntryPoint
class AutoTrackingService : Service() {

    @Inject lateinit var trackingRepository: TrackingRepository
    @Inject lateinit var authRepository: AuthRepository
    @Inject lateinit var settingsRepository: SettingsRepository
    @Inject lateinit var stateRecorder: TrackingStateRecorder
    @Inject lateinit var timeProvider: TimeProvider
    @Inject lateinit var detector: WorkDetector
    @Inject lateinit var foregroundPoller: ForegroundAppPoller
    @Inject lateinit var manager: AutoTrackingManager

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    // Outlives the service so a pending end still reaches the backend after stopSelf()/onDestroy().
    private val endScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private lateinit var notificationFactory: TrackingNotificationFactory
    private var collector: LocationCollector? = null
    private var loopJob: Job? = null
    private var isForegroundStarted = false

    @Volatile private var notificationKey: String? = null
    @Volatile private var displayedSession: ActiveSession? = null
    @Volatile private var lastStandbyWorkText: String? = null

    private var lastStartAttemptAtMs = 0L
    private var lastSyncAttemptAtMs = 0L
    private var startError: ErrorCode? = null

    override fun onCreate() {
        super.onCreate()
        notificationFactory = TrackingNotificationFactory(this)
        notificationFactory.ensureAutoChannel()
        collector = LocationCollector(
            context = this,
            scope = serviceScope,
            trackingRepository = trackingRepository,
            stateRecorder = stateRecorder,
            settingsRepository = settingsRepository,
            timeProvider = timeProvider,
            onStateChanged = { refreshNotification() },
            onSessionEndedRemotely = { markSessionEndedRemotely() },
        )
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!startForegroundPlaceholder()) return START_NOT_STICKY
        if (loopJob?.isActive != true) {
            loopJob = serviceScope.launch { runLoop() }
        }
        return START_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Standby stays armed after the task is swiped away so tracking can start on work.
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        loopJob?.cancel()
        loopJob = null
        collector?.stop()
        displayedSession = null
        stopForegroundCompat()
        manager.resetForStopped()
        serviceScope.cancel()
        // Turning auto mode off or logging out while a session is active: end it gracefully.
        endScope.launch {
            runCatching {
                val stored = trackingRepository.storedSession() ?: return@runCatching
                if (!stored.isEndPending) trackingRepository.endSession() else trackingRepository.syncPendingNow()
                manager.update { it.copy(lastAutoEndAtMs = timeProvider.now()) }
            }
            endScope.cancel()
        }
        super.onDestroy()
    }

    // --- foreground notification ---

    private fun startForegroundPlaceholder(): Boolean {
        if (isForegroundStarted) return true
        return try {
            val type = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            } else {
                0
            }
            ServiceCompat.startForeground(
                this,
                TrackingNotificationFactory.AUTO_NOTIFICATION_ID,
                notificationFactory.buildStandbyNotification(),
                type,
            )
            notificationKey = "standby:"
            isForegroundStarted = true
            true
        } catch (e: Exception) {
            val error = if (!hasLocationPermission(this)) {
                ErrorCode.LOCATION_PERMISSION_DENIED
            } else {
                ErrorCode.FOREGROUND_SERVICE_START_FAILED
            }
            manager.update { AutoTrackingStatus(lastError = error) }
            isForegroundStarted = false
            stopSelf()
            false
        }
    }

    private fun stopForegroundCompat() {
        if (!isForegroundStarted) return
        runCatching { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE) }
        isForegroundStarted = false
        notificationKey = null
    }

    @Synchronized
    private fun refreshNotification() {
        if (!isForegroundStarted) return
        val session = displayedSession
        if (session != null) {
            showActiveNotificationLocked(session)
        } else {
            showStandbyNotificationLocked(lastStandbyWorkText)
        }
    }

    @Synchronized
    private fun showStandbyNotificationLocked(workText: String?) {
        if (!isForegroundStarted) return
        lastStandbyWorkText = workText
        val key = "standby:${workText.orEmpty()}"
        if (key == notificationKey) return
        notificationKey = key
        runCatching {
            getSystemService(NotificationManager::class.java)
                ?.notify(TrackingNotificationFactory.AUTO_NOTIFICATION_ID, notificationFactory.buildStandbyNotification(workText))
        }
    }

    @Synchronized
    private fun showActiveNotificationLocked(session: ActiveSession) {
        if (!isForegroundStarted) return
        displayedSession = session
        val gpsLine = collector?.gpsStatusLine().orEmpty()
        val key = "active:${session.sessionId}:$gpsLine"
        if (key == notificationKey) return
        notificationKey = key
        runCatching {
            getSystemService(NotificationManager::class.java)?.notify(
                TrackingNotificationFactory.AUTO_NOTIFICATION_ID,
                notificationFactory.buildActiveNotification(session, gpsLine, allowStop = false),
            )
        }
    }

    /** Called from the collector on the IO dispatcher; marks the displayed session cleared. */
    private fun markSessionEndedRemotely() {
        displayedSession = null
    }

    // --- main loop ---

    private suspend fun runLoop() {
        while (currentCoroutineContext().isActive) {
            try {
                tick()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                startError = ErrorCode.UNKNOWN
                manager.update { it.copy(lastError = ErrorCode.UNKNOWN) }
            }
            delay(TICK_MS)
        }
    }

    private suspend fun tick() {
        val now = timeProvider.now()
        val settings = settingsRepository.current()
        val profile = authRepository.currentProfile()
        val eligible = settings.autoTrackingEnabled && profile?.isAutoModeEligible == true &&
            authRepository.isAuthenticated()
        if (!eligible) {
            val hadSession = trackingRepository.storedSession() != null
            endAnySession()
            collector?.stop()
            displayedSession = null
            manager.update {
                AutoTrackingStatus(
                    serviceRunning = false,
                    lastAutoStartAtMs = it.lastAutoStartAtMs,
                    lastAutoEndAtMs = if (hadSession) now else it.lastAutoEndAtMs,
                )
            }
            stopForegroundCompat()
            stopSelf()
            return
        }

        // 1. Feed foreground telemetry from Usage access (no-op without the permission).
        foregroundPoller.poll(now)?.let { fg ->
            if (now - fg.seenAtMs <= FOREGROUND_REPORT_WINDOW_MS) {
                detector.onForeground(fg.platform, fg.seenAtMs)
            }
        }

        // 2. Evaluate combined notification + foreground signals.
        val assessment = detector.evaluate(now)

        if (assessment.active) {
            handleActiveWork(assessment, now)
        } else {
            handleIdle(now)
        }
    }

    private suspend fun handleActiveWork(assessment: WorkAssessment, now: Long) {
        var stored = trackingRepository.storedSession()

        // A previous session may still be waiting for its end confirmation (offline at end).
        // Retry it before opening a new session; startSession rejects while one is stored.
        if (stored?.isEndPending == true && now - lastSyncAttemptAtMs >= SYNC_RETRY_MS) {
            lastSyncAttemptAtMs = now
            trackingRepository.syncPendingNow()
            stored = trackingRepository.storedSession()
        }

        if (stored == null && now - lastStartAttemptAtMs >= START_RETRY_MS) {
            lastStartAttemptAtMs = now
            val platform = assessment.platform ?: DeliveryPlatform.WOLT
            when (val result = trackingRepository.startSession(platform)) {
                is AppResult.Success -> {
                    startError = null
                    manager.update { it.copy(lastAutoStartAtMs = timeProvider.now()) }
                }

                is AppResult.Failure -> {
                    val code = result.error.code
                    startError = code.takeIf { it != ErrorCode.SESSION_ALREADY_ACTIVE }
                }
            }
            stored = trackingRepository.storedSession()
        }

        val active = stored?.takeIf { !it.isEndPending }
        if (active != null) {
            startError = null
            displayedSession = active
            if (collector?.isCollecting != true) collector?.start(active)
            refreshNotification()
            manager.update {
                it.copy(
                    serviceRunning = true,
                    workActive = true,
                    activePlatform = active.platform,
                    signalSource = assessment.source,
                    lastSignalAtMs = assessment.lastSignalAtMs,
                    idleEndsAtMs = assessment.idleEndsAtMs,
                    lastError = null,
                )
            }
        } else {
            // Work is detected but the session could not be opened yet (offline/backend) or
            // the previous end is still syncing. Stay in standby and retry automatically.
            collector?.stop()
            displayedSession = null
            showStandbyNotificationLocked(standbyTextForWork(assessment))
            manager.update {
                it.copy(
                    serviceRunning = true,
                    workActive = true,
                    activePlatform = assessment.platform,
                    signalSource = assessment.source,
                    lastSignalAtMs = assessment.lastSignalAtMs,
                    idleEndsAtMs = assessment.idleEndsAtMs,
                    lastError = startError,
                )
            }
        }
    }

    private suspend fun handleIdle(now: Long) {
        val stored = trackingRepository.storedSession()
        if (stored != null) {
            collector?.stop()
            displayedSession = null
            if (!stored.isEndPending) {
                // No work detected for the idle grace window: end collection immediately and
                // confirm the end with the backend (retried automatically while offline).
                trackingRepository.endSession()
                lastSyncAttemptAtMs = now
                manager.update { it.copy(lastAutoEndAtMs = now) }
            } else if (now - lastSyncAttemptAtMs >= SYNC_RETRY_MS) {
                lastSyncAttemptAtMs = now
                trackingRepository.syncPendingNow()
            }
        }
        startError = null
        collector?.stop()
        displayedSession = null
        showStandbyNotificationLocked(null)
        manager.update {
            it.copy(
                serviceRunning = true,
                workActive = false,
                activePlatform = null,
                signalSource = WorkSignalSource.NONE,
                lastSignalAtMs = null,
                idleEndsAtMs = null,
                lastError = null,
            )
        }
    }

    private suspend fun endAnySession() {
        val stored = trackingRepository.storedSession() ?: return
        if (!stored.isEndPending) trackingRepository.endSession() else trackingRepository.syncPendingNow()
    }

    private fun standbyTextForWork(assessment: WorkAssessment): String? {
        val platform = assessment.platform ?: return null
        val label = when (platform) {
            DeliveryPlatform.WOLT -> getString(R.string.platform_wolt)
            DeliveryPlatform.EFOOD -> getString(R.string.platform_efood)
            DeliveryPlatform.OTHER -> getString(R.string.platform_other)
        }
        return getString(R.string.auto_standby_work_text, label)
    }

    companion object {
        const val ACTION_ENSURE = "com.couriertrack.tracking.auto.action.ENSURE"
        private const val TICK_MS = 2_000L
        private const val START_RETRY_MS = 15_000L
        private const val SYNC_RETRY_MS = 15_000L
        private const val FOREGROUND_REPORT_WINDOW_MS = 10 * 60_000L
    }
}
