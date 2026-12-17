package com.couriertrack.tracking.service

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.couriertrack.common.time.TimeProvider
import com.couriertrack.tracking.auto.WorkAppPackages
import com.couriertrack.tracking.auto.WorkDetector
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject

/**
 * Listens only to Wolt / eFood notifications. Notification content is never stored or
 * logged; only the fact that the work app posted or removed an ongoing notification (a
 * strong signal that the courier is online / has active work) is forwarded to [WorkDetector].
 */
@AndroidEntryPoint
class WorkNotificationListener : NotificationListenerService() {

    @Inject lateinit var detector: WorkDetector
    @Inject lateinit var timeProvider: TimeProvider

    override fun onListenerConnected() {
        super.onListenerConnected()
        syncOngoingNotifications()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val notification = sbn ?: return
        val platform = WorkAppPackages.platformOf(notification.packageName) ?: return
        detector.onNotificationPosted(platform, isOngoing(notification.notification), timeProvider.now())
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        val notification = sbn ?: return
        val platform = WorkAppPackages.platformOf(notification.packageName) ?: return
        if (!isOngoing(notification.notification)) return
        // Work apps can keep several ongoing notifications; only clear the signal once the
        // last ongoing one from that package is gone.
        val stillOngoing = runCatching {
            activeNotifications.any { active ->
                active != null &&
                    active.packageName == notification.packageName &&
                    isOngoing(active.notification)
            }
        }.getOrDefault(false)
        if (!stillOngoing) {
            detector.onNotificationRemoved(platform, ongoing = true, timeProvider.now())
        }
    }

    private fun syncOngoingNotifications() {
        val active = runCatching { activeNotifications }.getOrNull() ?: return
        val ongoingPlatforms = active.mapNotNull { sbn ->
            sbn?.takeIf { isOngoing(it.notification) }
                ?.let { WorkAppPackages.platformOf(it.packageName) }
        }.toSet()
        detector.syncOngoing(ongoingPlatforms, timeProvider.now())
    }

    private fun isOngoing(notification: Notification?): Boolean {
        val flags = notification?.flags ?: return false
        return flags and (Notification.FLAG_ONGOING_EVENT or Notification.FLAG_FOREGROUND_SERVICE) != 0
    }
}
