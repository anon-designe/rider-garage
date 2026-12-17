package com.couriertrack.presentation.util

import android.Manifest
import android.app.AppOpsManager
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Build
import android.os.PowerManager
import android.os.Process
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner

data class TrackingPermissionState(
    val fineGranted: Boolean,
    val coarseGranted: Boolean,
) {
    val hasAnyLocation: Boolean get() = fineGranted || coarseGranted
}

fun checkTrackingPermissions(context: Context): TrackingPermissionState {
    val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
        PackageManager.PERMISSION_GRANTED
    val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) ==
        PackageManager.PERMISSION_GRANTED
    return TrackingPermissionState(fineGranted = fine, coarseGranted = coarse)
}

/** FINE + COARSE are requested together on Android 12+ so the user can pick "Precise". */
fun requiredTrackingPermissions(): Array<String> {
    val permissions = mutableListOf(
        Manifest.permission.ACCESS_FINE_LOCATION,
        Manifest.permission.ACCESS_COARSE_LOCATION,
    )
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        permissions += Manifest.permission.POST_NOTIFICATIONS
    }
    return permissions.toTypedArray()
}

fun isLocationEnabled(context: Context): Boolean {
    val manager = context.getSystemService(LocationManager::class.java) ?: return false
    return runCatching { LocationManagerCompat.isLocationEnabled(manager) }.getOrDefault(false)
}

/** Re-reads location permission state whenever the screen resumes (e.g. back from Settings). */
@Composable
fun rememberTrackingPermissions(): State<TrackingPermissionState> {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val state = remember { mutableStateOf(checkTrackingPermissions(context)) }
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                state.value = checkTrackingPermissions(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    return state
}

/** Re-reads whether system location (GPS) is enabled whenever the screen resumes. */
@Composable
fun rememberLocationEnabled(): State<Boolean> {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val state = remember { mutableStateOf(isLocationEnabled(context)) }
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                state.value = isLocationEnabled(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    return state
}

// --- Auto-tracking access checks ---

data class AutoAccessState(
    val fineLocation: Boolean = false,
    val coarseLocation: Boolean = false,
    val gpsEnabled: Boolean = false,
    val notificationsGranted: Boolean = false,
    val notificationAccess: Boolean = false,
    val usageAccess: Boolean = false,
    val batteryOptimizationIgnored: Boolean = false,
) {
    val preciseLocation: Boolean get() = fineLocation && gpsEnabled
    val hasAnyLocation: Boolean get() = fineLocation || coarseLocation

    /** Everything needed to arm auto-tracking in the background. */
    val allRequired: Boolean
        get() = fineLocation && gpsEnabled && notificationsGranted && notificationAccess && usageAccess
}

fun checkAutoAccess(context: Context): AutoAccessState {
    val location = checkTrackingPermissions(context)
    val notifications = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
    } else {
        true
    }
    val notificationAccess = runCatching {
        NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)
    }.getOrDefault(false)
    val usageAccess = runCatching {
        val appOps = context.getSystemService(AppOpsManager::class.java) ?: return@runCatching false
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            appOps.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        } else {
            @Suppress("DEPRECATION")
            appOps.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        }
        mode == AppOpsManager.MODE_ALLOWED
    }.getOrDefault(false)
    val batteryIgnored = runCatching {
        context.getSystemService(PowerManager::class.java)
            ?.isIgnoringBatteryOptimizations(context.packageName) == true
    }.getOrDefault(false)
    return AutoAccessState(
        fineLocation = location.fineGranted,
        coarseLocation = location.coarseGranted,
        gpsEnabled = isLocationEnabled(context),
        notificationsGranted = notifications,
        notificationAccess = notificationAccess,
        usageAccess = usageAccess,
        batteryOptimizationIgnored = batteryIgnored,
    )
}

/**
 * Re-checks the auto-tracking permissions whenever the screen resumes and whenever
 * [refreshKey] changes (e.g. after a runtime permission result).
 */
@Composable
fun rememberAutoAccessState(refreshKey: Int = 0): State<AutoAccessState> {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val state = remember(refreshKey) { mutableStateOf(checkAutoAccess(context)) }
    DisposableEffect(lifecycleOwner, refreshKey) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                state.value = checkAutoAccess(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    return state
}
