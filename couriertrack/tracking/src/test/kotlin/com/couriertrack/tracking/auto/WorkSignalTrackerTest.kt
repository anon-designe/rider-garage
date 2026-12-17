package com.couriertrack.tracking.auto

import com.couriertrack.domain.model.DeliveryPlatform
import com.couriertrack.domain.model.WorkSignalSource
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WorkSignalTrackerTest {

    private val fgFreshMs = 30_000L
    private val notifFreshMs = 120_000L
    private val idleGraceMs = 180_000L
    private val recentFgMs = 600_000L

    private fun tracker() = WorkSignalTracker(
        foregroundFreshMs = fgFreshMs,
        notificationFreshMs = notifFreshMs,
        idleGraceMs = idleGraceMs,
        recentForegroundForNotificationMs = recentFgMs,
    )

    @Test
    fun `no signals means idle`() {
        val tracker = tracker()
        val result = tracker.evaluate(1_000L)
        assertFalse(result.active)
        assertNull(result.platform)
        assertEquals(WorkSignalSource.NONE, result.source)
        assertNull(result.idleEndsAtMs)
    }

    @Test
    fun `foreground work app opens a work window and idle grace ends it`() {
        val tracker = tracker()
        tracker.onForeground(DeliveryPlatform.WOLT, atMs = 10_000L)

        val live = tracker.evaluate(10_000L)
        assertTrue(live.active)
        assertEquals(DeliveryPlatform.WOLT, live.platform)
        assertEquals(WorkSignalSource.FOREGROUND, live.source)
        assertEquals(10_000L, live.lastSignalAtMs)
        assertEquals(10_000L + idleGraceMs, live.idleEndsAtMs)

        // Foreground signal expired after 30 s, but the session stays in grace.
        val grace = tracker.evaluate(10_000L + idleGraceMs)
        assertTrue(grace.active)
        assertEquals(WorkSignalSource.NONE, grace.source)
        assertEquals(DeliveryPlatform.WOLT, grace.platform)
        assertEquals(10_000L + idleGraceMs, grace.idleEndsAtMs)

        val ended = tracker.evaluate(10_000L + idleGraceMs + 1L)
        assertFalse(ended.active)
        assertNull(ended.platform)
        assertNull(ended.idleEndsAtMs)
    }

    @Test
    fun `repeated foreground polls keep the window fresh`() {
        val tracker = tracker()
        tracker.onForeground(DeliveryPlatform.EFOOD, atMs = 0L)
        assertTrue(tracker.evaluate(20_000L).active)
        tracker.onForeground(DeliveryPlatform.EFOOD, atMs = 20_000L)
        val result = tracker.evaluate(40_000L)
        assertTrue(result.active)
        assertEquals(WorkSignalSource.FOREGROUND, result.source)
        assertEquals(40_000L, result.lastSignalAtMs)
        assertFalse(tracker.evaluate(40_000L + idleGraceMs + 1L).active)
    }

    @Test
    fun `ongoing notification keeps work active until removed`() {
        val tracker = tracker()
        tracker.onOngoingObserved(DeliveryPlatform.EFOOD, atMs = 0L)
        val live = tracker.evaluate(0L)
        assertTrue(live.active)
        assertEquals(DeliveryPlatform.EFOOD, live.platform)
        assertEquals(WorkSignalSource.ONGOING_NOTIFICATION, live.source)

        // Still live long after any notification freshness window.
        val muchLater = tracker.evaluate(3_600_000L)
        assertTrue(muchLater.active)
        assertEquals(WorkSignalSource.ONGOING_NOTIFICATION, muchLater.source)
        assertEquals(3_600_000L, muchLater.lastSignalAtMs)

        // Removing the ongoing notification starts the idle grace countdown.
        tracker.onNotificationRemoved(DeliveryPlatform.EFOOD, ongoing = true, atMs = 3_601_000L)
        val grace = tracker.evaluate(3_602_000L)
        assertTrue(grace.active)
        assertEquals(WorkSignalSource.NONE, grace.source)
        assertEquals(3_600_000L + idleGraceMs, grace.idleEndsAtMs)
        assertFalse(tracker.evaluate(3_600_000L + idleGraceMs + 1L).active)
    }

    @Test
    fun `posted ongoing notification counts as ongoing`() {
        val tracker = tracker()
        tracker.onNotificationPosted(DeliveryPlatform.WOLT, ongoing = true, atMs = 5_000L)
        val result = tracker.evaluate(100_000L)
        assertTrue(result.active)
        assertEquals(WorkSignalSource.ONGOING_NOTIFICATION, result.source)
        assertTrue(tracker.evaluate(500_000L).active)
    }

    @Test
    fun `removing a non-ongoing notification does not stop an ongoing signal`() {
        val tracker = tracker()
        tracker.onOngoingObserved(DeliveryPlatform.WOLT, atMs = 0L)
        tracker.onNotificationRemoved(DeliveryPlatform.WOLT, ongoing = false, atMs = 1_000L)
        val result = tracker.evaluate(2_000L)
        assertTrue(result.active)
        assertEquals(WorkSignalSource.ONGOING_NOTIFICATION, result.source)
    }

    @Test
    fun `a notification alone without a recent app open is ignored`() {
        val tracker = tracker()
        tracker.onNotificationPosted(DeliveryPlatform.WOLT, ongoing = false, atMs = 10_000L)
        val result = tracker.evaluate(10_000L)
        assertFalse(result.active)
        assertNull(result.platform)
    }

    @Test
    fun `notification counts when the work app was opened recently`() {
        val tracker = tracker()
        tracker.onForeground(DeliveryPlatform.WOLT, atMs = 0L)
        // Foreground is no longer fresh after 60 s.
        assertFalse(tracker.evaluate(60_000L).active)

        tracker.onNotificationPosted(DeliveryPlatform.WOLT, ongoing = false, atMs = 70_000L)
        val result = tracker.evaluate(70_000L)
        assertTrue(result.active)
        assertEquals(DeliveryPlatform.WOLT, result.platform)
        assertEquals(WorkSignalSource.NOTIFICATION, result.source)
        assertEquals(70_000L, result.lastSignalAtMs)
    }

    @Test
    fun `notification counts while already inside an active work window`() {
        val tracker = tracker()
        tracker.onOngoingObserved(DeliveryPlatform.EFOOD, atMs = 0L)
        tracker.evaluate(0L)
        tracker.onNotificationRemoved(DeliveryPlatform.EFOOD, ongoing = true, atMs = 1_000L)
        tracker.onNotificationPosted(DeliveryPlatform.EFOOD, ongoing = false, atMs = 20_000L)
        val result = tracker.evaluate(20_000L)
        assertTrue(result.active)
        assertEquals(WorkSignalSource.NOTIFICATION, result.source)
    }

    @Test
    fun `foreground signal wins over notification for the same platform`() {
        val tracker = tracker()
        tracker.onNotificationPosted(DeliveryPlatform.WOLT, ongoing = true, atMs = 1_000L)
        tracker.onForeground(DeliveryPlatform.WOLT, atMs = 2_000L)
        val result = tracker.evaluate(3_000L)
        assertTrue(result.active)
        assertEquals(WorkSignalSource.FOREGROUND, result.source)
        assertEquals(3_000L, result.lastSignalAtMs)
    }

    @Test
    fun `two platforms resolve to the most recent strongest signal`() {
        val tracker = tracker()
        tracker.onNotificationPosted(DeliveryPlatform.WOLT, ongoing = true, atMs = 1_000L)
        tracker.onForeground(DeliveryPlatform.EFOOD, atMs = 2_000L)
        val result = tracker.evaluate(3_000L)
        assertEquals(DeliveryPlatform.EFOOD, result.platform)
        assertEquals(WorkSignalSource.FOREGROUND, result.source)
    }

    @Test
    fun `stale signals are forgotten after retention`() {
        val tracker = tracker()
        tracker.onForeground(DeliveryPlatform.WOLT, atMs = 0L)
        tracker.onNotificationPosted(DeliveryPlatform.WOLT, ongoing = false, atMs = 1_000L)
        assertTrue(tracker.evaluate(1_000L).active)
        // Long after the window and retention expired, the notification must not revive it.
        assertFalse(tracker.evaluate(30 * 60_000L).active)
        tracker.onNotificationPosted(DeliveryPlatform.WOLT, ongoing = false, atMs = 30 * 60_000L + 1_000L)
        val revived = tracker.evaluate(30 * 60_000L + 2_000L)
        assertFalse(revived.active)
    }

    @Test
    fun `sync ongoing clears stale presence and keeps current platforms`() {
        val tracker = tracker()
        tracker.onOngoingObserved(DeliveryPlatform.WOLT, atMs = 0L)
        assertTrue(tracker.evaluate(1_000L).active)

        tracker.syncOngoing(setOf(DeliveryPlatform.EFOOD), atMs = 2_000L)
        val result = tracker.evaluate(2_000L)
        assertTrue(result.active)
        assertEquals(DeliveryPlatform.EFOOD, result.platform)
        assertEquals(WorkSignalSource.ONGOING_NOTIFICATION, result.source)

        // All ongoing notifications vanished (e.g. eFood shift ended): grace closes the window.
        tracker.syncOngoing(emptySet(), atMs = 3_000L)
        assertFalse(tracker.evaluate(3_000L + idleGraceMs + 1L).active)
        // The closed window must not be revived by a stale mapping or unrelated notification.
        tracker.onNotificationPosted(DeliveryPlatform.WOLT, ongoing = false, atMs = 4_000L + idleGraceMs + 1L)
        assertFalse(tracker.evaluate(4_000L + idleGraceMs + 1L).active)
    }

    @Test
    fun `work app packages map to delivery platforms`() {
        assertEquals(DeliveryPlatform.WOLT, WorkAppPackages.platformOf(WorkAppPackages.WOLT_COURIER))
        assertEquals(DeliveryPlatform.EFOOD, WorkAppPackages.platformOf(WorkAppPackages.EFOOD_RIDER))
        assertNull(WorkAppPackages.platformOf("com.example.other"))
        assertNull(WorkAppPackages.platformOf(null))
        assertEquals(2, WorkAppPackages.all.size)
    }
}
