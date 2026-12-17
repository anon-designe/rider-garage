package com.couriertrack.common.format

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

object Formatters {
    /** Formats a duration as HH:MM:SS. Negative values are clamped to zero. */
    fun formatDuration(durationMs: Long): String {
        val totalSeconds = (durationMs.coerceAtLeast(0L)) / 1000L
        val hours = totalSeconds / 3600
        val minutes = (totalSeconds % 3600) / 60
        val seconds = totalSeconds % 60
        return String.format(Locale.US, "%02d:%02d:%02d", hours, minutes, seconds)
    }

    fun formatDistance(meters: Double): String {
        val safeMeters = meters.coerceAtLeast(0.0)
        return if (safeMeters < 1000.0) {
            String.format(Locale.US, "%.0f m", safeMeters)
        } else {
            String.format(Locale.US, "%.2f km", safeMeters / 1000.0)
        }
    }

    fun formatDateTime(epochMs: Long, locale: Locale = Locale.getDefault()): String {
        val formatter = DateTimeFormatter.ofPattern("dd MMM yyyy, HH:mm", locale)
        return Instant.ofEpochMilli(epochMs).atZone(ZoneId.systemDefault()).format(formatter)
    }

    fun formatTime(epochMs: Long, locale: Locale = Locale.getDefault()): String {
        val formatter = DateTimeFormatter.ofPattern("HH:mm", locale)
        return Instant.ofEpochMilli(epochMs).atZone(ZoneId.systemDefault()).format(formatter)
    }

    fun formatCoordinate(value: Double): String = String.format(Locale.US, "%.5f", value)

    fun formatAccuracy(meters: Float): String = String.format(Locale.US, "±%.0f m", meters)

    fun formatSpeed(metersPerSecond: Float?): String {
        if (metersPerSecond == null || metersPerSecond.isNaN() || metersPerSecond < 0f) return "—"
        return String.format(Locale.US, "%.1f km/h", metersPerSecond * 3.6f)
    }

    fun epochMillisToIsoUtc(epochMs: Long): String =
        DateTimeFormatter.ISO_INSTANT.format(Instant.ofEpochMilli(epochMs))

    /** Tolerant ISO-8601 parser used for provisional backend timestamps. */
    fun parseIsoToEpochMillis(value: String?): Long? {
        if (value.isNullOrBlank()) return null
        return runCatching { Instant.parse(value).toEpochMilli() }.getOrNull()
            ?: runCatching { java.time.OffsetDateTime.parse(value).toInstant().toEpochMilli() }.getOrNull()
    }
}
