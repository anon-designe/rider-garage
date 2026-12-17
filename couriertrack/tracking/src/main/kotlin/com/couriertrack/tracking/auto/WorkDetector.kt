package com.couriertrack.tracking.auto

import com.couriertrack.domain.model.DeliveryPlatform
import com.couriertrack.domain.model.WorkSignalSource
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Thread-safe holder around [WorkSignalTracker] shared by the notification listener, the
 * foreground-app poller and the standby service. State is intentionally in-memory only:
 * after a process restart the listener re-reads active ongoing notifications and the poller
 * re-reads the foreground app.
 */
@Singleton
class WorkDetector @Inject constructor() {

    private val lock = Any()
    private val tracker = WorkSignalTracker()

    fun onForeground(platform: DeliveryPlatform, atMs: Long) {
        synchronized(lock) { tracker.onForeground(platform, atMs) }
    }

    fun onNotificationPosted(platform: DeliveryPlatform, ongoing: Boolean, atMs: Long) {
        synchronized(lock) { tracker.onNotificationPosted(platform, ongoing, atMs) }
    }

    fun onNotificationRemoved(platform: DeliveryPlatform, ongoing: Boolean, atMs: Long) {
        synchronized(lock) { tracker.onNotificationRemoved(platform, ongoing, atMs) }
    }

    fun onOngoingObserved(platform: DeliveryPlatform, atMs: Long) {
        synchronized(lock) { tracker.onOngoingObserved(platform, atMs) }
    }

    fun syncOngoing(presentPlatforms: Set<DeliveryPlatform>, atMs: Long) {
        synchronized(lock) { tracker.syncOngoing(presentPlatforms, atMs) }
    }

    fun evaluate(nowMs: Long): WorkAssessment = synchronized(lock) { tracker.evaluate(nowMs) }

    /** Snapshot for diagnostics/UI without advancing the clock-based windows. */
    fun peek(nowMs: Long): WorkAssessment = synchronized(lock) { tracker.evaluate(nowMs) }

    companion object {
        val SIGNAL_SOURCES = WorkSignalSource.entries
    }
}
