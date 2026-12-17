package com.couriertrack.common.sync

import com.couriertrack.common.result.ErrorCode

/**
 * Pure retry / offline-queue policy. Kept in common so it is unit-testable and shared.
 */
object SyncPolicy {
    const val BASE_RETRY_DELAY_MS = 5_000L
    const val MAX_RETRY_DELAY_MS = 15 * 60 * 1000L
    const val DUPLICATE_DISTANCE_METERS = 1.5
    const val DUPLICATE_MAX_AGE_MS = 60_000L

    /**
     * Network/server/auth failures are retryable. Validation or expired-session rejections
     * are permanent for the individual location record.
     */
    fun isRetryable(code: ErrorCode): Boolean = when (code) {
        ErrorCode.NETWORK_UNAVAILABLE,
        ErrorCode.BACKEND_UNAVAILABLE,
        ErrorCode.SERVER_ERROR,
        ErrorCode.UNAUTHORIZED,
        ErrorCode.TOKEN_EXPIRED,
        ErrorCode.UNKNOWN,
        -> true

        ErrorCode.INVALID_CREDENTIALS,
        ErrorCode.DRIVER_NOT_FOUND,
        ErrorCode.VALIDATION,
        ErrorCode.SESSION_ALREADY_ACTIVE,
        ErrorCode.SESSION_EXPIRED,
        ErrorCode.LOGIN_REQUIRED,
        ErrorCode.LOCATION_PERMISSION_DENIED,
        ErrorCode.APPROXIMATE_LOCATION_ONLY,
        ErrorCode.GPS_DISABLED,
        ErrorCode.INSUFFICIENT_ACCURACY,
        ErrorCode.INVALID_LOCATION,
        ErrorCode.FOREGROUND_SERVICE_START_FAILED,
        ErrorCode.LOCATION_TRANSMISSION_FAILED,
        ErrorCode.NO_ACTIVE_SESSION,
        -> false
    }

    /** Exponential backoff: 5s, 10s, 20s ... capped at 15 minutes. */
    fun backoffDelayMs(retryCount: Int): Long {
        val safeCount = retryCount.coerceIn(0, 20)
        var delay = BASE_RETRY_DELAY_MS
        repeat(safeCount) {
            if (delay >= MAX_RETRY_DELAY_MS) return MAX_RETRY_DELAY_MS
            delay *= 2
        }
        return delay.coerceAtMost(MAX_RETRY_DELAY_MS)
    }

    /** A queued location is due when it has never been attempted or its backoff elapsed. */
    fun isDue(lastAttemptAtMs: Long?, retryCount: Int, nowMs: Long): Boolean {
        if (lastAttemptAtMs == null) return true
        if (nowMs < lastAttemptAtMs) return false
        return nowMs - lastAttemptAtMs >= backoffDelayMs(retryCount)
    }

    /** Static duplicate check used by the upload queue to avoid useless records. */
    fun isDuplicate(distanceMeters: Double?, elapsedMs: Long?): Boolean {
        if (distanceMeters == null || elapsedMs == null) return false
        if (distanceMeters >= DUPLICATE_DISTANCE_METERS) return false
        return elapsedMs in 0..DUPLICATE_MAX_AGE_MS
    }
}

enum class AccuracyBand { GOOD, FAIR, POOR, INSUFFICIENT }

object GpsPolicy {
    const val GOOD_ACCURACY_METERS = 15f
    const val FAIR_ACCURACY_METERS = 50f

    fun band(accuracyMeters: Float, minThresholdMeters: Int): AccuracyBand {
        if (!accuracyMeters.isFinite() || accuracyMeters <= 0f) return AccuracyBand.INSUFFICIENT
        if (accuracyMeters > minThresholdMeters) return AccuracyBand.INSUFFICIENT
        return when {
            accuracyMeters <= GOOD_ACCURACY_METERS -> AccuracyBand.GOOD
            accuracyMeters <= FAIR_ACCURACY_METERS -> AccuracyBand.FAIR
            else -> AccuracyBand.POOR
        }
    }
}
