package com.couriertrack.tracking.service

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Looper
import android.os.PowerManager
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
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationAvailability
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch

/**
 * Reusable GPS collection pipeline used by the automatic tracking service. It owns the
 * FusedLocation request, sequential fix processing, wake lock and GPS provider monitoring
 * for one active session. All fixes go through [TrackingRepository.submitLocation], so the
 * same accuracy validation, duplicate suppression and offline queueing rules apply.
 */
internal class LocationCollector(
    private val context: Context,
    private val scope: CoroutineScope,
    private val trackingRepository: TrackingRepository,
    private val stateRecorder: TrackingStateRecorder,
    private val settingsRepository: SettingsRepository,
    private val timeProvider: TimeProvider,
    private val onStateChanged: () -> Unit,
    private val onSessionEndedRemotely: () -> Unit,
) {
    private val fusedLocationClient: FusedLocationProviderClient =
        LocationServices.getFusedLocationProviderClient(context)

    private var wakeLock: PowerManager.WakeLock? = null
    private var locationChannel: Channel<Location>? = null
    private var processorJob: Job? = null
    private var settingsJob: Job? = null
    private var providerReceiverRegistered = false
    private var locationRequestIntervalMs: Long = -1L

    @Volatile private var collecting = false
    @Volatile private var session: ActiveSession? = null
    @Volatile private var lastGpsStatus: GpsSignalStatus = GpsSignalStatus.UNKNOWN
    @Volatile private var lastAccuracyMeters: Float? = null

    val isCollecting: Boolean get() = collecting

    private val providerChangeReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            updateGpsProviderState()
        }
    }

    private val locationCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            result.lastLocation?.let { location -> locationChannel?.trySend(location) }
        }

        override fun onLocationAvailability(availability: LocationAvailability) {
            if (!availability.isLocationAvailable) {
                lastGpsStatus = GpsSignalStatus.LOST
                stateRecorder.setGpsStatus(GpsSignalStatus.LOST)
                onStateChanged()
            }
        }
    }

    fun start(activeSession: ActiveSession) {
        if (collecting && session?.sessionId == activeSession.sessionId) return
        stop()
        session = activeSession
        collecting = true
        stateRecorder.setServiceRunning(true)
        stateRecorder.setLastError(null)
        acquireWakeLock()
        updateGpsProviderState()

        if (!hasLocationPermission(context)) {
            stateRecorder.setLastError(ErrorCode.LOCATION_PERMISSION_DENIED)
            stop()
            onStateChanged()
            return
        }

        registerProviderReceiver()
        startProcessingPipeline(activeSession)

        scope.launch {
            if (!collecting) return@launch
            val settings = settingsRepository.current()
            startLocationUpdates(settings.intervalSeconds.toLong() * 1000L)
            onStateChanged()
            settingsJob?.cancel()
            settingsJob = scope.launch {
                settingsRepository.settings.collect { current ->
                    val interval = current.intervalSeconds.toLong() * 1000L
                    if (interval != locationRequestIntervalMs) startLocationUpdates(interval)
                }
            }
        }
    }

    fun stop() {
        val wasCollecting = collecting
        collecting = false
        session = null
        runCatching { fusedLocationClient.removeLocationUpdates(locationCallback) }
        locationRequestIntervalMs = -1L
        locationChannel?.close()
        locationChannel = null
        processorJob?.cancel()
        processorJob = null
        settingsJob?.cancel()
        settingsJob = null
        if (providerReceiverRegistered) {
            runCatching { context.unregisterReceiver(providerChangeReceiver) }
            providerReceiverRegistered = false
        }
        releaseWakeLock()
        if (wasCollecting) stateRecorder.setServiceRunning(false)
    }

    fun gpsStatusLine(): String {
        val labelRes = when (lastGpsStatus) {
            GpsSignalStatus.GOOD -> R.string.gps_status_good
            GpsSignalStatus.FAIR -> R.string.gps_status_fair
            GpsSignalStatus.POOR -> R.string.gps_status_poor
            GpsSignalStatus.INSUFFICIENT -> R.string.gps_status_insufficient
            GpsSignalStatus.LOST -> R.string.gps_status_searching
            GpsSignalStatus.UNKNOWN -> R.string.gps_status_waiting
        }
        val base = context.getString(labelRes)
        val accuracy = lastAccuracyMeters
        return if (accuracy != null && accuracy.isFinite() && accuracy > 0f &&
            lastGpsStatus != GpsSignalStatus.LOST && lastGpsStatus != GpsSignalStatus.UNKNOWN
        ) {
            context.getString(R.string.gps_status_with_accuracy, base, accuracy.roundToInt())
        } else {
            base
        }
    }

    private fun startProcessingPipeline(activeSession: ActiveSession) {
        processorJob?.cancel()
        locationChannel?.close()
        val channel = Channel<Location>(Channel.UNLIMITED)
        locationChannel = channel
        processorJob = scope.launch(Dispatchers.IO) {
            for (location in channel) {
                handleLocation(activeSession, location)
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun startLocationUpdates(intervalMs: Long) {
        if (!collecting || !hasLocationPermission(context)) return
        val safeInterval = intervalMs.coerceIn(MIN_INTERVAL_MS, MAX_INTERVAL_MS)
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, safeInterval)
            .setMinUpdateIntervalMillis(safeInterval)
            .setMaxUpdateDelayMillis(safeInterval * 2)
            .setMinUpdateDistanceMeters(0f)
            .setWaitForAccurateLocation(false)
            .build()
        try {
            if (locationRequestIntervalMs > 0L) {
                fusedLocationClient.removeLocationUpdates(locationCallback)
            }
            fusedLocationClient.requestLocationUpdates(request, locationCallback, Looper.getMainLooper())
            locationRequestIntervalMs = safeInterval
        } catch (e: SecurityException) {
            stateRecorder.setLastError(ErrorCode.LOCATION_PERMISSION_DENIED)
            stop()
            onStateChanged()
        } catch (e: Exception) {
            stateRecorder.setLastError(ErrorCode.GPS_DISABLED)
            lastGpsStatus = GpsSignalStatus.LOST
            stateRecorder.setGpsStatus(GpsSignalStatus.LOST)
            onStateChanged()
        }
    }

    private suspend fun handleLocation(activeSession: ActiveSession, location: Location) {
        if (!collecting) return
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
            onStateChanged()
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
            onStateChanged()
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
                        stop()
                        onStateChanged()
                        onSessionEndedRemotely()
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
        onStateChanged()
    }

    private fun updateGpsProviderState() {
        val locationManager = context.getSystemService(LocationManager::class.java)
        val enabled = runCatching { LocationManagerCompat.isLocationEnabled(locationManager) }.getOrDefault(true)
        stateRecorder.setGpsEnabled(enabled)
        if (!enabled) {
            lastGpsStatus = GpsSignalStatus.LOST
            stateRecorder.setGpsStatus(GpsSignalStatus.LOST)
        }
        onStateChanged()
    }

    private fun registerProviderReceiver() {
        if (providerReceiverRegistered) return
        val filter = IntentFilter().apply {
            addAction(LocationManager.PROVIDERS_CHANGED_ACTION)
            addAction(LocationManager.MODE_CHANGED_ACTION)
        }
        providerReceiverRegistered = runCatching {
            // Protected system broadcasts, safe to receive from the system.
            ContextCompat.registerReceiver(context, providerChangeReceiver, filter, ContextCompat.RECEIVER_EXPORTED)
        }.isSuccess
    }

    @SuppressLint("WakelockTimeout")
    private fun acquireWakeLock() {
        if (wakeLock?.isHeld == true) return
        val powerManager = context.getSystemService(PowerManager::class.java)
        wakeLock = powerManager?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CourierTrack:AutoTracking")?.apply {
            setReferenceCounted(false)
            // Safety cap: 12h, well beyond a normal shift.
            acquire(MAX_WAKE_LOCK_MS)
        }
    }

    private fun releaseWakeLock() {
        runCatching { wakeLock?.takeIf { it.isHeld }?.release() }
        wakeLock = null
    }

    private companion object {
        const val MIN_INTERVAL_MS = 5_000L
        const val MAX_INTERVAL_MS = 60_000L
        const val FUTURE_TOLERANCE_MS = 60_000L
        const val MAX_WAKE_LOCK_MS = 12 * 60 * 60 * 1000L
    }
}

internal fun hasLocationPermission(context: Context): Boolean {
    val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
        PackageManager.PERMISSION_GRANTED
    val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) ==
        PackageManager.PERMISSION_GRANTED
    return fine || coarse
}
