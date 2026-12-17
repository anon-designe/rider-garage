package com.couriertrack.domain.model

import com.couriertrack.common.result.ErrorCode

/** What told the auto-detector that the courier is working in Wolt/eFood right now. */
enum class WorkSignalSource {
    /** The work app was the app in the foreground. */
    FOREGROUND,
    /** The work app holds an ongoing / foreground-service notification (online, active order). */
    ONGOING_NOTIFICATION,
    /** The work app posted a notification while the courier had it open recently or was already working. */
    NOTIFICATION,
    NONE,
}

/**
 * Runtime status of the automatic work-triggered tracking mode. Never persisted; the
 * standby service republishes it after a restart.
 */
data class AutoTrackingStatus(
    /** The standby foreground service that watches Wolt/eFood and owns the session. */
    val serviceRunning: Boolean = false,
    /** True while Wolt/eFood work is detected (including the idle grace window). */
    val workActive: Boolean = false,
    /** Platform inferred from the detected work app. */
    val activePlatform: DeliveryPlatform? = null,
    val signalSource: WorkSignalSource = WorkSignalSource.NONE,
    /** Time of the most recent work signal. */
    val lastSignalAtMs: Long? = null,
    /** When the active session will end automatically if no further signal arrives. */
    val idleEndsAtMs: Long? = null,
    val lastAutoStartAtMs: Long? = null,
    val lastAutoEndAtMs: Long? = null,
    val lastError: ErrorCode? = null,
)
