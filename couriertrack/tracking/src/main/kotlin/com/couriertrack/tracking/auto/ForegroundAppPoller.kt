package com.couriertrack.tracking.auto

import android.app.KeyguardManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.os.PowerManager
import com.couriertrack.domain.model.DeliveryPlatform
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

/** Foreground work app detected from UsageStats. */
data class ForegroundWorkApp(
    val platform: DeliveryPlatform,
    /** Timestamp to report as "seen in foreground"; refreshed to now while the screen is on. */
    val seenAtMs: Long,
    val packageName: String,
)

/**
 * Reads recent activity events (requires Usage access) to find the last app that came to the
 * foreground. Queries are incremental to stay cheap while the standby service polls.
 */
@Singleton
class ForegroundAppPoller @Inject constructor(
    @ApplicationContext private val context: Context,
) {
    private var lastQueryEndMs: Long = 0L
    private var lastPackage: String? = null
    private var lastEventAtMs: Long = 0L

    fun poll(nowMs: Long): ForegroundWorkApp? {
        if (!AutoAccess.hasUsageAccess(context)) return null
        val usageStats = context.getSystemService(UsageStatsManager::class.java) ?: return null
        val startMs = if (lastQueryEndMs == 0L) nowMs - INITIAL_LOOKBACK_MS else (lastQueryEndMs - 1_000L).coerceAtMost(nowMs)
        val events = runCatching { usageStats.queryEvents(startMs, nowMs) }.getOrNull() ?: return null
        val event = UsageEvents.Event()
        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            if (event.eventType == UsageEvents.Event.ACTIVITY_RESUMED ||
                event.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND
            ) {
                val pkg = event.packageName ?: continue
                if (event.timeStamp >= lastEventAtMs) {
                    lastEventAtMs = event.timeStamp
                    lastPackage = pkg
                }
            }
        }
        lastQueryEndMs = nowMs

        val pkg = lastPackage ?: return null
        val platform = WorkAppPackages.platformOf(pkg) ?: return null
        val screenOn = runCatching {
            context.getSystemService(PowerManager::class.java)?.isInteractive == true
        }.getOrDefault(false)
        val locked = runCatching {
            context.getSystemService(KeyguardManager::class.java)?.isKeyguardLocked == true
        }.getOrDefault(true)
        // While the screen is on and unlocked the last foreground app is still on screen,
        // so each poll refreshes the signal. With the screen off only fresh events count.
        val seenAt = if (screenOn && !locked && nowMs - lastEventAtMs <= FOREGROUND_STALE_MS) {
            nowMs
        } else {
            lastEventAtMs
        }
        return ForegroundWorkApp(platform = platform, seenAtMs = seenAt, packageName = pkg)
    }

    companion object {
        private const val INITIAL_LOOKBACK_MS = 10 * 60_000L
        private const val FOREGROUND_STALE_MS = 10 * 60_000L
    }
}
