package com.couriertrack.domain.repository

import com.couriertrack.common.result.AppResult
import com.couriertrack.common.result.ErrorCode
import com.couriertrack.domain.model.ActiveSession
import com.couriertrack.domain.model.AppLanguage
import com.couriertrack.domain.model.AppSettings
import com.couriertrack.domain.model.AutoTrackingStatus
import com.couriertrack.domain.model.CourierProfile
import com.couriertrack.domain.model.DeliveryPlatform
import com.couriertrack.domain.model.GeoFix
import com.couriertrack.domain.model.LocationAcceptance
import com.couriertrack.domain.model.SessionPage
import com.couriertrack.domain.model.TrackingSession
import com.couriertrack.domain.model.TrackingSnapshot
import com.couriertrack.domain.model.TrackingRuntimeState
import com.couriertrack.domain.model.ThemeMode
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.StateFlow

interface AuthRepository {
    /** True when a usable access token (or refresh token) is stored. */
    suspend fun isAuthenticated(): Boolean

    /** Attempts a silent refresh when the access token is missing or expired. */
    suspend fun refreshSessionIfNeeded(): Boolean

    suspend fun login(identifier: String, password: String, rememberMe: Boolean): AppResult<CourierProfile>

    /**
     * Links this device with the Wolt/eFood App ID from the Rider Garage driver profile,
     * without email/password. The returned profile carries [CourierProfile.appId] which
     * enables automatic work-triggered tracking.
     */
    suspend fun pairWithAppId(appId: String): AppResult<CourierProfile>

    /**
     * Zero-touch linking: identifies this device by its stable [deviceId] and links it to the
     * courier configured as the auto-link default on the backend. No App ID or password needed.
     */
    suspend fun autoLink(deviceId: String): AppResult<CourierProfile>

    suspend fun logout()

    suspend fun currentCourierId(): String?

    /** Cached profile of the signed-in courier, or null when signed out. */
    suspend fun currentProfile(): CourierProfile?

    fun observeProfile(): Flow<CourierProfile?>

    /** Emits when the backend rejects the session and refresh cannot recover it. */
    val sessionExpiredEvents: Flow<Unit>
}

interface TrackingRepository {
    fun observeSnapshot(): Flow<TrackingSnapshot>

    fun observeCachedSessions(): Flow<List<TrackingSession>>

    suspend fun activeSessionOnce(): ActiveSession?

    /** The stored session including one whose end is still pending backend confirmation. */
    suspend fun storedSession(): ActiveSession?

    suspend fun startSession(platform: DeliveryPlatform): AppResult<ActiveSession>

    /**
     * Ends the session: local collection stops immediately and the backend is notified.
     * On network/backend failure the session stays [ActiveSession.isEndPending] and is retried.
     */
    suspend fun endSession(): AppResult<Unit>

    suspend fun submitLocation(fix: GeoFix): AppResult<LocationAcceptance>

    /** Flushes queued locations (in order) and then confirms a pending session end if present. */
    suspend fun syncPendingNow(): AppResult<Unit>

    suspend fun endPendingSessionIfNeeded(): AppResult<Unit>

    suspend fun getSessionHistory(page: Int, pageSize: Int = 20, forceRefresh: Boolean = false): AppResult<SessionPage>
}

/** Mutable runtime state owned by the tracking layer. */
interface TrackingStateRecorder {
    fun setServiceRunning(running: Boolean)
    fun setGpsEnabled(enabled: Boolean)
    fun setLastFix(fix: GeoFix?)
    fun setGpsStatus(status: com.couriertrack.domain.model.GpsSignalStatus)
    fun setCurrentAccuracy(accuracyMeters: Float?)
    fun setLastError(code: ErrorCode?)
    fun reset()
}

interface TrackingRuntimeStateStore : TrackingStateRecorder {
    val state: StateFlow<TrackingRuntimeState>
}

interface SettingsRepository {
    val settings: Flow<AppSettings>
    suspend fun current(): AppSettings
    suspend fun setLanguage(language: AppLanguage)
    suspend fun setTheme(theme: ThemeMode)
    suspend fun setIntervalSeconds(seconds: Int): Boolean
    suspend fun setMinAccuracyMeters(meters: Int): Boolean
    suspend fun setAutoTrackingEnabled(enabled: Boolean)
}

interface ConnectivityObserver {
    /** Emits true when a validated internet connection is available. */
    val isOnline: Flow<Boolean>
}

interface SyncScheduler {
    fun scheduleImmediateSync()
    fun scheduleRetry()
    fun ensurePeriodicSync()
}

interface TrackingServiceLauncher {
    /** Starts the foreground location service. Returns false when Android refuses the start. */
    fun start(): Boolean
    /** Stops the service immediately (removes location updates and the foreground notification). */
    fun stop()
}

/**
 * Controls the automatic work-triggered tracking mode for App-ID linked profiles.
 * The standby foreground service watches Wolt/eFood and starts/ends sessions by itself.
 */
interface AutoTrackingController {
    val status: StateFlow<AutoTrackingStatus>

    /**
     * Starts (or keeps) the standby foreground service. Must be called while the app is
     * visible (Android 12+ forbids starting a foreground service from the background).
     */
    fun startStandby(): Boolean

    /** Stops the standby service and ends any automatically started session. */
    fun stopStandby()
}

/** Clears device-local courier data on logout (queue, cached history, active session). */
interface UserDataCleaner {
    suspend fun clearLocalUserData()
}
