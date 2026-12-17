package com.couriertrack.tracking.service

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationManager
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationManager
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.couriertrack.common.geo.GeoMath
import com.couriertrack.common.result.AppResult
import com.couriertrack.common.result.ErrorCode
import com.couriertrack.common.sync.AccuracyBand
import com.couriertrack.common.sync.GpsPolicy
import com.couriertrack.common.time.TimeProvider
import com.couriertrack.domain.model.ActiveSession
import com.couriertrack.domain.model.GeoFix
import com.couriertrack.domain.model.GpsSignalStatus
import com.couriertrack.domain.repository.SettingsRepository
import com.couriertrack.domain.repository.TrackingRepository
import com.couriertrack.domain.repository.TrackingStateRecorder
import com.couriertrack.tracking.R
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationAvailability
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority

/**
 * Foreground location service for an explicitly started courier session.
 *
 * - Only runs while an active session exists (never silent/background tracking).
 * - Location fixes are processed sequentially through a channel to preserve chronological order.
 * - The service is START_STICKY: if the process is killed and Android restarts it, it
 *   reconciles with the persisted active session; otherwise it stops itself.
 */
@AndroidEntryPoint
class LocationTrackingService : Service() {

    @Inject lateinit var trackingRepository: TrackingRepository
    @Inject lateinit var stateRecorder: TrackingStateRecorder
    @Inject lateinit var settingsRepository: SettingsRepository
    @Inject lateinit var timeProvider: TimeProvider

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    // Separate scope so ending the session still reaches the backend after stopSelf().
    private val endSessionScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private lateinit var notificationFactory: TrackingNotificationFactory
    private var fusedLocationClient: FusedLocationProviderClient? = null
    private var wakeLock: PowerManager.WakeLock? = null

    @Volatile private var activeSession: ActiveSession? = null
    @Volatile private var trackingStarted = false
    @Volatile private var lastGpsStatus: GpsSignalStatus = GpsSignalStatus.UNKNOWN
    @Volatile private var lastAccuracyMeters: Float? = null

    private var isForegroundStarted = false
    private var providerReceiverRegistered = false
    private var locationRequestIntervalMs: Long = -1L

    private var locationChannel: Channel<Location>? = null
    private var processorJob: Job? = null
    private var settingsJob: Job? = null

    private val providerChangeReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            updateGpsProviderState()
        }
    }

    private val locationCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            result.lastLocation?.let { location ->
                locationChannel?.trySend(location)
            }
        }

        override fun onLocationAvailability(availability: LocationAvailability) {
            if (!availability.isLocationAvailable) {
                lastGpsStatus = GpsSignalStatus.LOST
                stateRecorder.setGpsStatus(GpsSignalStatus.LOST)
                refreshNotification()
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        notificationFactory = TrackingNotificationFactory(this)
        notificationFactory.ensureChannel()
        fusedLocationClient = LocationServices.getFusedLocationProviderClient(this)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return when (intent?.action) {
            ACTION_STOP -> {
                stopTrackingAndEndSession()
                START_NOT_STICKY
            }

            else -> {
                // Called for ACTION_START and for system sticky restarts (null intent).
                if (!startForegroundPlaceholder()) return START_NOT_STICKY
                startTrackingIfActive()
                START_STICKY
            }
        }
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Keep tracking while the explicit session is active; the notification stays visible.
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        stopTrackingInternal()
        serviceScope.cancel()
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
                TrackingNotificationFactory.NOTIFICATION_ID,
                notificationFactory.buildStartingNotification(),
                type,
            )
            isForegroundStarted = true
            true
        } catch (e: Exception) {
            val error = if (!hasLocationPermission()) {
                ErrorCode.LOCATION_PERMISSION_DENIED
            } else {
                ErrorCode.FOREGROUND_SERVICE_START_FAILED
            }
            stateRecorder.setLastError(error)
            stateRecorder.setServiceRunning(false)
            stopTrackingInternal()
            stopSelf()
            false
        }
    }

    private fun stopForegroundCompat() {
        if (!isForegroundStarted) return
        runCatching { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE) }
        isForegroundStarted = false
    }

    private fun refreshNotification() {
        val session = activeSession ?: return
        if (!isForegroundStarted) return
        val notification = notificationFactory.buildActiveNotification(session, currentGpsLine())
        runCatching {
            val manager = getSystemService(NotificationManager::class.java)
            manager?.notify(TrackingNotificationFactory.NOTIFICATION_ID, notification)
        }
    }

    private fun currentGpsLine(): String {
        val labelRes = when (lastGpsStatus) {
            GpsSignalStatus.GOOD -> R.string.gps_status_good
            GpsSignalStatus.FAIR -> R.string.gps_status_fair
            GpsSignalStatus.POOR -> R.string.gps_status_poor
            GpsSignalStatus.INSUFFICIENT -> R.string.gps_status_insufficient
            GpsSignalStatus.LOST -> R.string.gps_status_searching
            GpsSignalStatus.UNKNOWN -> R.string.gps_status_waiting
        }
        val base = getString(labelRes)
        val accuracy = lastAccuracyMeters
        return if (accuracy != null && accuracy.isFinite() && accuracy > 0f &&
            lastGpsStatus != GpsSignalStatus.LOST && lastGpsStatus != GpsSignalStatus.UNKNOWN
        ) {
            getString(R.string.gps_status_with_accuracy, base, accuracy.roundToInt())
        } else {
            base
        }
    }

    // --- tracking lifecycle ---

    private fun startTrackingIfActive() {
        if (trackingStarted) return
        serviceScope.launch {
            val session = trackingRepository.activeSessionOnce()
            if (session == null) {
                // Session ended or missing: never keep a foreground service alive.
                stopForegroundCompat()
                stopSelf()
                return@launch
            }
            activeSession = session
            stateRecorder.setServiceRunning(true)
            stateRecorder.setLastError(null)
            acquireWakeLock()
            updateGpsProviderState()

            if (!hasLocationPermission()) {
                stateRecorder.setLastError(ErrorCode.LOCATION_PERMISSION_DENIED)
                stopTrackingInternal()
                stopForegroundCompat()
                stopSelf()
                return@launch
            }

            registerProviderReceiver()
            startProcessingPipeline(session)

            val settings = settingsRepository.current()
            startLocationUpdates(settings.intervalSeconds.toLong() * 1000L)
            refreshNotification()

            settingsJob?.cancel()
            settingsJob = serviceScope.launch {
                settingsRepository.settings.collect { current ->
                    val interval = current.intervalSeconds.toLong() * 1000L
                    if (interval != locationRequestIntervalMs) {
                        startLocationUpdates(interval)
                    }
                }
            }
        }
    }

    private fun startProcessingPipeline(session: ActiveSession) {
        processorJob?.cancel()
        locationChannel?.close()
        val channel = Channel<Location>(Channel.UNLIMITED)
        locationChannel = channel
        processorJob = serviceScope.launch(Dispatchers.IO) {
            for (location in channel) {
                handleLocation(session, location)
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun startLocationUpdates(intervalMs: Long) {
        if (!hasLocationPermission()) return
        val client = fusedLocationClient ?: return
        val safeInterval = intervalMs.coerceIn(MIN_INTERVAL_MS, MAX_INTERVAL_MS)
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, safeInterval)
            .setMinUpdateIntervalMillis(safeInterval)
            .setMaxUpdateDelayMillis(safeInterval * 2)
            .setMinUpdateDistanceMeters(0f)
            .setWaitForAccurateLocation(false)
            .build()
        try {
            if (locationRequestIntervalMs > 0L) {
                client.removeLocationUpdates(locationCallback)
            }
            client.requestLocationUpdates(request, locationCallback, Looper.getMainLooper())
            locationRequestIntervalMs = safeInterval
            trackingStarted = true
        } catch (e: SecurityException) {
            stateRecorder.setLastError(ErrorCode.LOCATION_PERMISSION_DENIED)
            stopTrackingInternal()
            stopForegroundCompat()
            stopSelf()
        } catch (e: Exception) {
            stateRecorder.setLastError(ErrorCode.GPS_DISABLED)
            lastGpsStatus = GpsSignalStatus.LOST
            stateRecorder.setGpsStatus(GpsSignalStatus.LOST)
            refreshNotification()
        }
    }

    private suspend fun handleLocation(session: ActiveSession, location: Location) {
        if (!trackingStarted) return
        val currentSettings = settingsRepository.current()
        val now = timeProvider.now()
        val locationTime = if (location.time > 0L) location.time.coerceAtMost(now + FUTURE_TOLERANCE_MS) else now
        val accuracy = if (location.hasAccuracy()) location.accuracy else Float.NaN
        val fix = GeoFix(
            latitude = location.latitude,
            longitude = location.longitude,
            accuracyMeters = accuracy,
            speedMps = if (location.hasSpeed() && location.speed >= 0f) location.speed else null,
            bearingDeg = if (location.hasBearing() && location.bearing >= 0f) location.bearing else null,
            altitudeMeters = if (location.hasAltitude()) location.altitude else null,
            timestampMs = locationTime,
        )

        if (!GeoMath.isValidCoordinate(fix.latitude, fix.longitude)) {
            lastGpsStatus = GpsSignalStatus.LOST
            stateRecorder.setGpsStatus(GpsSignalStatus.LOST)
            stateRecorder.setLastError(ErrorCode.INVALID_LOCATION)
            refreshNotification()
            return
        }

        val validAccuracy = accuracy.takeIf { it.isFinite() && it > 0f }
        lastAccuracyMeters = validAccuracy
        stateRecorder.setLastFix(fix)
        stateRecorder.setCurrentAccuracy(validAccuracy)

        val band = GpsPolicy.band(accuracy, currentSettings.minAccuracyMeters)
        val status = when (band) {
            AccuracyBand.GOOD -> GpsSignalStatus.GOOD
            AccuracyBand.FAIR -> GpsSignalStatus.FAIR
            AccuracyBand.POOR -> GpsSignalStatus.POOR
            AccuracyBand.INSUFFICIENT -> GpsSignalStatus.INSUFFICIENT
        }
        lastGpsStatus = status
        stateRecorder.setGpsStatus(status)

        if (band == AccuracyBand.INSUFFICIENT) {
            stateRecorder.setLastError(ErrorCode.INSUFFICIENT_ACCURACY)
            refreshNotification()
            return
        }

        when (val result = trackingRepository.submitLocation(fix)) {
            is AppResult.Success -> {
                stateRecorder.setLastError(null)
                stateRecorder.setGpsEnabled(true)
                stateRecorder.setGpsStatus(if (status == GpsSignalStatus.INSUFFICIENT) GpsSignalStatus.GOOD else status)
            }

            is AppResult.Failure -> {
                when (result.error.code) {
                    ErrorCode.NO_ACTIVE_SESSION -> {
                        // Session was ended elsewhere: stop collecting immediately.
                        stopTrackingInternal()
                        stopForegroundCompat()
                        stopSelf()
                        return
                    }

                    ErrorCode.INSUFFICIENT_ACCURACY -> {
                        lastGpsStatus = GpsSignalStatus.INSUFFICIENT
                        stateRecorder.setGpsStatus(GpsSignalStatus.INSUFFICIENT)
                        stateRecorder.setLastError(ErrorCode.INSUFFICIENT_ACCURACY)
                    }

                    else -> stateRecorder.setLastError(result.error.code)
                }
            }
        }
        refreshNotification()
    }

    private fun updateGpsProviderState() {
        val locationManager = getSystemService(LocationManager::class.java)
        val enabled = runCatching { LocationManagerCompat.isLocationEnabled(locationManager) }.getOrDefault(true)
        stateRecorder.setGpsEnabled(enabled)
        if (!enabled) {
            lastGpsStatus = GpsSignalStatus.LOST
            stateRecorder.setGpsStatus(GpsSignalStatus.LOST)
        }
        refreshNotification()
    }

    private fun stopTrackingAndEndSession() {
        // Stop collection and remove the notification immediately, then confirm the end
        // with the backend on a scope that survives this service instance.
        stopTrackingInternal()
        stopForegroundCompat()
        stopSelf()
        endSessionScope.launch {
            runCatching { trackingRepository.endSession() }
            endSessionScope.cancel()
        }
    }

    private fun stopTrackingInternal() {
        trackingStarted = false
        runCatching { fusedLocationClient?.removeLocationUpdates(locationCallback) }
        locationRequestIntervalMs = -1L
        locationChannel?.close()
        locationChannel = null
        processorJob?.cancel()
        processorJob = null
        settingsJob?.cancel()
        settingsJob = null
        if (providerReceiverRegistered) {
            runCatching { unregisterReceiver(providerChangeReceiver) }
            providerReceiverRegistered = false
        }
        releaseWakeLock()
        stateRecorder.setServiceRunning(false)
    }

    private fun hasLocationPermission(): Boolean {
        val fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    private fun registerProviderReceiver() {
        if (providerReceiverRegistered) return
        val filter = IntentFilter().apply {
            addAction(LocationManager.PROVIDERS_CHANGED_ACTION)
            addAction(LocationManager.MODE_CHANGED_ACTION)
        }
        val registered = runCatching {
            // These are protected system broadcasts, safe to receive from the system.
            ContextCompat.registerReceiver(this, providerChangeReceiver, filter, ContextCompat.RECEIVER_EXPORTED)
        }.isSuccess
        providerReceiverRegistered = registered
    }

    @SuppressLint("WakelockTimeout")
    private fun acquireWakeLock() {
        if (wakeLock?.isHeld == true) return
        val powerManager = getSystemService(PowerManager::class.java)
        wakeLock = powerManager?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CourierTrack:LocationTracking")?.apply {
            setReferenceCounted(false)
            // Safety cap: 12h, well beyond a normal shift.
            acquire(MAX_WAKE_LOCK_MS)
        }
    }

    private fun releaseWakeLock() {
        runCatching { wakeLock?.takeIf { it.isHeld }?.release() }
        wakeLock = null
    }

    companion object {
        const val ACTION_START = "com.couriertrack.tracking.action.START"
        const val ACTION_STOP = "com.couriertrack.tracking.action.STOP"
        const val NOTIFICATION_ID = TrackingNotificationFactory.NOTIFICATION_ID
        private const val MIN_INTERVAL_MS = 5_000L
        private const val MAX_INTERVAL_MS = 60_000L
        private const val FUTURE_TOLERANCE_MS = 60_000L
        private const val MAX_WAKE_LOCK_MS = 12 * 60 * 60 * 1000L
    }
}
