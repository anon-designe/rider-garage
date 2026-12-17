package com.couriertrack.presentation.util

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings

fun openLocationSettings(context: Context) {
    runCatching { context.startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)) }
}

fun openAppSettings(context: Context) {
    runCatching {
        context.startActivity(
            Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:${context.packageName}"),
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    }
}

fun openBatteryOptimizationSettings(context: Context) {
    val direct = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    val opened = runCatching { context.startActivity(direct) }.isSuccess
    if (!opened) openAppSettings(context)
}

/** Opens the system "Notification access" list where the courier enables CourierTrack. */
fun openNotificationListenerSettings(context: Context) {
    val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
    val opened = runCatching { context.startActivity(intent) }.isSuccess
    if (!opened) openAppSettings(context)
}

/** Opens the system "Usage access" list where the courier enables CourierTrack. */
fun openUsageAccessSettings(context: Context) {
    val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
    val opened = runCatching { context.startActivity(intent) }.isSuccess
    if (!opened) openAppSettings(context)
}

/** Opens the system notification settings for this app (Android 13+ notification permission). */
fun openNotificationSettings(context: Context) {
    val intent = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
    } else {
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
    }
    val opened = runCatching { context.startActivity(intent) }.isSuccess
    if (!opened) openAppSettings(context)
}
