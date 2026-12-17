package com.couriertrack.tracking.auto

import com.couriertrack.domain.model.DeliveryPlatform
import com.couriertrack.domain.model.WorkSignalSource

/** Result of evaluating the Wolt/eFood work signals at a point in time. */
data class WorkAssessment(
    /** True while work is detected, including the idle grace window before auto-ending. */
    val active: Boolean,
    val platform: DeliveryPlatform? = null,
    val source: WorkSignalSource = WorkSignalSource.NONE,
    /** Time of the most recent work signal (or last known time while in grace). */
    val lastSignalAtMs: Long? = null,
    /** When the session will be ended automatically if no further signal arrives. */
    val idleEndsAtMs: Long? = null,
) {
    companion object {
        val IDLE = WorkAssessment(active = false)
    }
}

/**
 * Pure, clock-injected work detector for auto-tracking.
 *
 * Signals per work platform (Wolt / eFood):
 * - foreground: the work app is the app currently visible on screen (recently seen);
 * - ongoing notification: the work app shows an ongoing / foreground-service notification
 *   (courier apps keep this while online / with an active order);
 * - notification: any notification posted by the work app; it only counts while the app was
 *   opened recently or the courier was already inside an active work window, so unrelated
 *   marketing notifications cannot start tracking out of the blue.
 *
 * A work window opens on any live signal and stays open while signals keep arriving; once no
 * signal is seen for [idleGraceMs] the window closes and tracking ends automatically.
 */
class WorkSignalTracker(
    private val foregroundFreshMs: Long = DEFAULT_FOREGROUND_FRESH_MS,
    private val notificationFreshMs: Long = DEFAULT_NOTIFICATION_FRESH_MS,
    private val idleGraceMs: Long = DEFAULT_IDLE_GRACE_MS,
    private val recentForegroundForNotificationMs: Long = DEFAULT_RECENT_FOREGROUND_MS,
    private val retentionMs: Long = DEFAULT_RETENTION_MS,
) {
    private class PlatformSignals {
        var foregroundAtMs: Long? = null
        var ongoingPresent: Boolean = false
        var ongoingSeenAtMs: Long? = null
        var notificationAtMs: Long? = null

        fun latestEventAtMs(): Long? =
            listOfNotNull(foregroundAtMs, ongoingSeenAtMs, notificationAtMs).maxOrNull()
    }

    private data class Candidate(
        val platform: DeliveryPlatform,
        val source: WorkSignalSource,
        val latestEventAtMs: Long,
    )

    private val signals = mutableMapOf<DeliveryPlatform, PlatformSignals>()
    private var lastLiveAtMs: Long? = null
    private var lastPlatform: DeliveryPlatform? = null
    private var lastSource: WorkSignalSource = WorkSignalSource.NONE

    fun onForeground(platform: DeliveryPlatform, atMs: Long) {
        val state = state(platform)
        state.foregroundAtMs = maxOf(state.foregroundAtMs ?: Long.MIN_VALUE, atMs)
    }

    fun onNotificationPosted(platform: DeliveryPlatform, ongoing: Boolean, atMs: Long) {
        val state = state(platform)
        state.notificationAtMs = maxOf(state.notificationAtMs ?: Long.MIN_VALUE, atMs)
        if (ongoing) {
            state.ongoingPresent = true
            state.ongoingSeenAtMs = maxOf(state.ongoingSeenAtMs ?: Long.MIN_VALUE, atMs)
        }
    }

    fun onNotificationRemoved(platform: DeliveryPlatform, ongoing: Boolean, atMs: Long) {
        if (!ongoing) return
        val state = signals[platform] ?: return
        state.ongoingPresent = false
    }

    /** Called when we enumerate currently active notifications (initial state, listener reconnect). */
    fun onOngoingObserved(platform: DeliveryPlatform, atMs: Long) {
        val state = state(platform)
        state.ongoingPresent = true
        state.ongoingSeenAtMs = maxOf(state.ongoingSeenAtMs ?: Long.MIN_VALUE, atMs)
    }

    /**
     * Reconciles ongoing notification presence with the listener's full snapshot. Ongoing
     * notifications that vanished while the listener was disconnected are cleared so a stale
     * flag cannot keep a session alive forever.
     */
    fun syncOngoing(presentPlatforms: Set<DeliveryPlatform>, atMs: Long) {
        for ((platform, state) in signals) {
            val present = platform in presentPlatforms
            state.ongoingPresent = present
            if (present) {
                state.ongoingSeenAtMs = maxOf(state.ongoingSeenAtMs ?: Long.MIN_VALUE, atMs)
            }
        }
        for (platform in presentPlatforms) {
            val state = state(platform)
            state.ongoingPresent = true
            state.ongoingSeenAtMs = maxOf(state.ongoingSeenAtMs ?: Long.MIN_VALUE, atMs)
        }
    }

    fun evaluate(nowMs: Long): WorkAssessment {
        val previousLiveAt = lastLiveAtMs
        val windowOpen = previousLiveAt != null && nowMs - previousLiveAt <= idleGraceMs
        val candidates = mutableListOf<Candidate>()

        for ((platform, state) in signals) {
            val foregroundFresh = state.foregroundAtMs?.let { nowMs - it in 0..foregroundFreshMs } == true
            val ongoingLive = state.ongoingPresent
            val recentForeground = state.foregroundAtMs?.let { nowMs - it in 0..recentForegroundForNotificationMs } == true
            val notificationFresh = state.notificationAtMs?.let { nowMs - it in 0..notificationFreshMs } == true
            val notificationLive = notificationFresh && (ongoingLive || recentForeground || windowOpen)

            val source = when {
                foregroundFresh -> WorkSignalSource.FOREGROUND
                ongoingLive -> WorkSignalSource.ONGOING_NOTIFICATION
                notificationLive -> WorkSignalSource.NOTIFICATION
                else -> WorkSignalSource.NONE
            }
            if (source != WorkSignalSource.NONE) {
                candidates += Candidate(platform, source, state.latestEventAtMs() ?: nowMs)
            }
        }

        if (candidates.isNotEmpty()) {
            lastLiveAtMs = nowMs
            val best = candidates.maxWith(
                compareBy<Candidate> { sourcePriority(it.source) }.thenBy { it.latestEventAtMs },
            )
            lastPlatform = best.platform
            lastSource = best.source
        }

        val lastLive = lastLiveAtMs
        val active = lastLive != null && nowMs - lastLive <= idleGraceMs
        if (active) {
            return WorkAssessment(
                active = true,
                platform = lastPlatform,
                source = if (candidates.isNotEmpty()) lastSource else WorkSignalSource.NONE,
                lastSignalAtMs = lastLive,
                idleEndsAtMs = lastLive + idleGraceMs,
            )
        }

        if (lastLive != null && nowMs - lastLive > retentionMs) {
            // Forget stale one-off signals so an old notification cannot revive the window.
            signals.values.forEach { state ->
                state.foregroundAtMs = null
                state.notificationAtMs = null
            }
            lastLiveAtMs = null
            lastPlatform = null
            lastSource = WorkSignalSource.NONE
        }
        return WorkAssessment(
            active = false,
            platform = null,
            source = WorkSignalSource.NONE,
            lastSignalAtMs = lastLive,
            idleEndsAtMs = null,
        )
    }

    private fun state(platform: DeliveryPlatform): PlatformSignals =
        signals.getOrPut(platform) { PlatformSignals() }

    private fun sourcePriority(source: WorkSignalSource): Int = when (source) {
        WorkSignalSource.FOREGROUND -> 3
        WorkSignalSource.ONGOING_NOTIFICATION -> 2
        WorkSignalSource.NOTIFICATION -> 1
        WorkSignalSource.NONE -> 0
    }

    companion object {
        const val DEFAULT_FOREGROUND_FRESH_MS = 30_000L
        const val DEFAULT_NOTIFICATION_FRESH_MS = 120_000L
        const val DEFAULT_IDLE_GRACE_MS = 180_000L
        const val DEFAULT_RECENT_FOREGROUND_MS = 10 * 60_000L
        const val DEFAULT_RETENTION_MS = 15 * 60_000L
    }
}
