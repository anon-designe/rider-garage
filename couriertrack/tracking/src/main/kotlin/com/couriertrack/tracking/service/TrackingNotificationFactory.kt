package com.couriertrack.tracking.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import com.couriertrack.domain.model.ActiveSession
import com.couriertrack.domain.model.DeliveryPlatform
import com.couriertrack.tracking.R

/**
 * Builds the persistent foreground-service notification. The chronometer shows the live
 * session duration; actions let the courier reopen the app or stop tracking explicitly.
 */
class TrackingNotificationFactory(private val context: Context) {

    fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(NotificationManager::class.java)
            if (manager.getNotificationChannel(CHANNEL_ID) == null) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    context.getString(R.string.tracking_channel_name),
                    NotificationManager.IMPORTANCE_LOW,
                ).apply {
                    description = context.getString(R.string.tracking_channel_description)
                    setShowBadge(false)
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                }
                manager.createNotificationChannel(channel)
            }
        }
    }

    fun buildStartingNotification(): Notification =
        NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_tracking)
            .setColor(NOTIFICATION_COLOR)
            .setContentTitle(context.getString(R.string.tracking_notification_title))
            .setContentText(context.getString(R.string.tracking_notification_starting))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()

    fun ensureAutoChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(NotificationManager::class.java)
            if (manager.getNotificationChannel(AUTO_CHANNEL_ID) == null) {
                val channel = NotificationChannel(
                    AUTO_CHANNEL_ID,
                    context.getString(R.string.auto_channel_name),
                    NotificationManager.IMPORTANCE_LOW,
                ).apply {
                    description = context.getString(R.string.auto_channel_description)
                    setShowBadge(false)
                }
                manager.createNotificationChannel(channel)
            }
        }
    }

    /** Persistent low-priority notification shown while the auto-tracking standby service runs. */
    fun buildStandbyNotification(workText: String? = null): Notification {
        val openPendingIntent = openAppPendingIntent()
        val text = workText ?: context.getString(R.string.auto_standby_text)
        return NotificationCompat.Builder(context, AUTO_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_tracking)
            .setColor(NOTIFICATION_COLOR)
            .setContentTitle(context.getString(R.string.auto_standby_title))
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(openPendingIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setAutoCancel(false)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    fun buildActiveNotification(session: ActiveSession, gpsLine: String, allowStop: Boolean = true): Notification {
        val openPendingIntent = openAppPendingIntent()
        val platformLabel = context.getString(platformLabelRes(session.platform))
        val text = context.getString(R.string.tracking_notification_text, platformLabel)
        val bigText = context.getString(R.string.tracking_notification_big_text, platformLabel, gpsLine)
        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_tracking)
            .setColor(NOTIFICATION_COLOR)
            .setContentTitle(context.getString(R.string.tracking_notification_title))
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(bigText))
            .setContentIntent(openPendingIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setAutoCancel(false)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setWhen(session.startedAtMs)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .addAction(0, context.getString(R.string.tracking_notification_open), openPendingIntent)
        if (allowStop) {
            val stopIntent = Intent(context, LocationTrackingService::class.java)
                .setAction(LocationTrackingService.ACTION_STOP)
            val stopPendingIntent = PendingIntent.getService(
                context,
                REQUEST_STOP,
                stopIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            builder.addAction(0, context.getString(R.string.tracking_notification_stop), stopPendingIntent)
        }
        return builder.build()
    }

    private fun openAppPendingIntent(): PendingIntent {
        val openIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        } ?: Intent()
        return PendingIntent.getActivity(
            context,
            REQUEST_OPEN,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun platformLabelRes(platform: DeliveryPlatform): Int = when (platform) {
        DeliveryPlatform.WOLT -> R.string.platform_wolt
        DeliveryPlatform.EFOOD -> R.string.platform_efood
        DeliveryPlatform.OTHER -> R.string.platform_other
    }

    companion object {
        const val CHANNEL_ID = "couriertrack_tracking"
        const val AUTO_CHANNEL_ID = "couriertrack_auto"
        const val NOTIFICATION_ID = 4201
        const val AUTO_NOTIFICATION_ID = 4202
        private const val REQUEST_OPEN = 101
        private const val REQUEST_STOP = 102
        private const val NOTIFICATION_COLOR = 0xFF0B6E64.toInt()
    }
}
