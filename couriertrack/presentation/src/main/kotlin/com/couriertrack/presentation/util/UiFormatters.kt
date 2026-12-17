package com.couriertrack.presentation.util

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import com.couriertrack.common.format.Formatters
import com.couriertrack.core.designsystem.theme.BrandAmber
import com.couriertrack.core.designsystem.theme.BrandGreen
import com.couriertrack.core.designsystem.theme.BrandRed
import com.couriertrack.domain.model.DeliveryPlatform
import com.couriertrack.domain.model.GpsSignalStatus
import com.couriertrack.domain.model.SessionSyncStatus
import com.couriertrack.presentation.R
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.delay

/** Ticking clock for live durations and relative timestamps. */
@Composable
fun rememberNowTicker(intervalMs: Long = 1000L): State<Long> {
    val now = remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(intervalMs) {
        while (true) {
            now.longValue = System.currentTimeMillis()
            delay(intervalMs)
        }
    }
    return now
}

/** Becomes true only after [condition] stayed true for [delayMs]; avoids UI flicker. */
@Composable
fun rememberDelayedTrue(condition: Boolean, delayMs: Long = 1200L): Boolean {
    var delayed by remember { mutableStateOf(false) }
    LaunchedEffect(condition, delayMs) {
        if (condition) {
            delay(delayMs)
            delayed = true
        } else {
            delayed = false
        }
    }
    return condition && delayed
}

@Composable
fun platformLabel(platform: DeliveryPlatform): String = stringResource(
    when (platform) {
        DeliveryPlatform.WOLT -> R.string.platform_name_wolt
        DeliveryPlatform.EFOOD -> R.string.platform_name_efood
        DeliveryPlatform.OTHER -> R.string.platform_name_other
    },
)

@Composable
fun gpsStatusLabel(status: GpsSignalStatus): String = stringResource(
    when (status) {
        GpsSignalStatus.GOOD -> R.string.gps_label_good
        GpsSignalStatus.FAIR -> R.string.gps_label_fair
        GpsSignalStatus.POOR -> R.string.gps_label_poor
        GpsSignalStatus.INSUFFICIENT -> R.string.gps_label_insufficient
        GpsSignalStatus.LOST -> R.string.gps_label_lost
        GpsSignalStatus.UNKNOWN -> R.string.gps_label_waiting
    },
)

fun gpsStatusColor(status: GpsSignalStatus): Color = when (status) {
    GpsSignalStatus.GOOD -> BrandGreen
    GpsSignalStatus.FAIR -> Color(0xFF0E9F8E)
    GpsSignalStatus.POOR, GpsSignalStatus.INSUFFICIENT -> BrandAmber
    GpsSignalStatus.LOST -> BrandRed
    GpsSignalStatus.UNKNOWN -> Color(0xFF8A96A3)
}

@Composable
fun syncStatusLabel(status: SessionSyncStatus): String = stringResource(
    when (status) {
        SessionSyncStatus.SYNCED -> R.string.sync_status_synced
        SessionSyncStatus.PENDING_SYNC -> R.string.sync_status_pending
        SessionSyncStatus.LOCAL_ONLY -> R.string.sync_status_local
    },
)

fun syncStatusColor(status: SessionSyncStatus): Color = when (status) {
    SessionSyncStatus.SYNCED -> BrandGreen
    SessionSyncStatus.PENDING_SYNC -> BrandAmber
    SessionSyncStatus.LOCAL_ONLY -> Color(0xFF8A96A3)
}

@Composable
fun relativeTimeText(epochMs: Long?, nowMs: Long): String {
    if (epochMs == null) return stringResource(R.string.time_never)
    val diff = (nowMs - epochMs).coerceAtLeast(0L)
    return when {
        diff < 5_000L -> stringResource(R.string.time_just_now)
        diff < 60_000L -> stringResource(R.string.time_seconds_ago, (diff / 1000L).toInt())
        diff < 3_600_000L -> stringResource(R.string.time_minutes_ago, (diff / 60_000L).toInt())
        diff < 86_400_000L -> stringResource(R.string.time_hours_ago, (diff / 3_600_000L).toInt())
        else -> stringResource(R.string.time_days_ago, (diff / 86_400_000L).toInt())
    }
}

fun formatDuration(durationMs: Long): String = Formatters.formatDuration(durationMs)

fun formatDistance(meters: Double?): String = if (meters == null) "—" else Formatters.formatDistance(meters)

fun formatDateTime(epochMs: Long, locale: Locale, zone: ZoneId = ZoneId.systemDefault()): String =
    DateTimeFormatter.ofPattern("d MMM yyyy, HH:mm", locale).format(Instant.ofEpochMilli(epochMs).atZone(zone))

fun formatTime(epochMs: Long, locale: Locale, zone: ZoneId = ZoneId.systemDefault()): String =
    DateTimeFormatter.ofPattern("HH:mm", locale).format(Instant.ofEpochMilli(epochMs).atZone(zone))

fun formatClock(epochMs: Long, locale: Locale, zone: ZoneId = ZoneId.systemDefault()): String =
    DateTimeFormatter.ofPattern("HH:mm:ss", locale).format(Instant.ofEpochMilli(epochMs).atZone(zone))

fun formatCoordinate(value: Double): String = String.format(Locale.US, "%.5f", value)

fun formatAccuracy(accuracyMeters: Float?): String =
    if (accuracyMeters == null || !accuracyMeters.isFinite() || accuracyMeters <= 0f) "—"
    else "±${accuracyMeters.toInt()} m"

fun formatSpeed(speedMps: Float?): String =
    if (speedMps == null || !speedMps.isFinite() || speedMps < 0f) "—"
    else String.format(Locale.US, "%.1f km/h", speedMps * 3.6f)
