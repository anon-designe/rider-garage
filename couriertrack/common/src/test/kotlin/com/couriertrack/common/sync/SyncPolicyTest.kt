package com.couriertrack.common.sync

import com.couriertrack.common.result.ErrorCode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncPolicyTest {

    @Test
    fun `backoff doubles from 5s and caps at 15 minutes`() {
        assertEquals(5_000L, SyncPolicy.backoffDelayMs(0))
        assertEquals(10_000L, SyncPolicy.backoffDelayMs(1))
        assertEquals(20_000L, SyncPolicy.backoffDelayMs(2))
        assertEquals(40_000L, SyncPolicy.backoffDelayMs(3))
        assertEquals(80_000L, SyncPolicy.backoffDelayMs(4))
        assertEquals(160_000L, SyncPolicy.backoffDelayMs(5))
        assertEquals(320_000L, SyncPolicy.backoffDelayMs(6))
        assertEquals(640_000L, SyncPolicy.backoffDelayMs(7))
        assertEquals(900_000L, SyncPolicy.backoffDelayMs(8))
        assertEquals(900_000L, SyncPolicy.backoffDelayMs(20))
        assertEquals(900_000L, SyncPolicy.backoffDelayMs(100))
        assertEquals(5_000L, SyncPolicy.backoffDelayMs(-3))
    }

    @Test
    fun `record is due when never attempted or backoff elapsed`() {
        assertTrue(SyncPolicy.isDue(null, 0, 1_000L))
        assertFalse(SyncPolicy.isDue(10_000L, 0, 14_999L))
        assertTrue(SyncPolicy.isDue(10_000L, 0, 15_000L))
        // retryCount 1 -> 10s delay
        assertFalse(SyncPolicy.isDue(10_000L, 1, 19_999L))
        assertTrue(SyncPolicy.isDue(10_000L, 1, 20_000L))
        // clock moved backwards: do not send yet
        assertFalse(SyncPolicy.isDue(10_000L, 0, 9_000L))
    }

    @Test
    fun `duplicate rule requires close distance and recent fix`() {
        assertFalse(SyncPolicy.isDuplicate(null, 1_000L))
        assertFalse(SyncPolicy.isDuplicate(0.5, null))
        assertTrue(SyncPolicy.isDuplicate(0.0, 0L))
        assertTrue(SyncPolicy.isDuplicate(1.4, 60_000L))
        assertFalse(SyncPolicy.isDuplicate(1.5, 1_000L))
        assertFalse(SyncPolicy.isDuplicate(0.2, 60_001L))
        assertFalse(SyncPolicy.isDuplicate(0.2, -1L))
        assertFalse(SyncPolicy.isDuplicate(2.0, 1_000L))
    }

    @Test
    fun `retryable classification`() {
        listOf(
            ErrorCode.NETWORK_UNAVAILABLE,
            ErrorCode.BACKEND_UNAVAILABLE,
            ErrorCode.SERVER_ERROR,
            ErrorCode.UNAUTHORIZED,
            ErrorCode.TOKEN_EXPIRED,
            ErrorCode.UNKNOWN,
        ).forEach { assertTrue("$it should be retryable", SyncPolicy.isRetryable(it)) }

        listOf(
            ErrorCode.INVALID_CREDENTIALS,
            ErrorCode.VALIDATION,
            ErrorCode.SESSION_ALREADY_ACTIVE,
            ErrorCode.SESSION_EXPIRED,
            ErrorCode.LOGIN_REQUIRED,
            ErrorCode.LOCATION_PERMISSION_DENIED,
            ErrorCode.APPROXIMATE_LOCATION_ONLY,
            ErrorCode.GPS_DISABLED,
            ErrorCode.INSUFFICIENT_ACCURACY,
            ErrorCode.INVALID_LOCATION,
            ErrorCode.FOREGROUND_SERVICE_START_FAILED,
            ErrorCode.LOCATION_TRANSMISSION_FAILED,
            ErrorCode.NO_ACTIVE_SESSION,
        ).forEach { assertFalse("$it should not be retryable", SyncPolicy.isRetryable(it)) }
    }

    @Test
    fun `accuracy bands respect threshold`() {
        assertEquals(AccuracyBand.GOOD, GpsPolicy.band(5f, 100))
        assertEquals(AccuracyBand.GOOD, GpsPolicy.band(15f, 100))
        assertEquals(AccuracyBand.FAIR, GpsPolicy.band(15.1f, 100))
        assertEquals(AccuracyBand.FAIR, GpsPolicy.band(50f, 100))
        assertEquals(AccuracyBand.POOR, GpsPolicy.band(50.1f, 100))
        assertEquals(AccuracyBand.POOR, GpsPolicy.band(100f, 100))
        assertEquals(AccuracyBand.INSUFFICIENT, GpsPolicy.band(100.1f, 100))
        assertEquals(AccuracyBand.INSUFFICIENT, GpsPolicy.band(20f, 10))
        assertEquals(AccuracyBand.INSUFFICIENT, GpsPolicy.band(0f, 100))
        assertEquals(AccuracyBand.INSUFFICIENT, GpsPolicy.band(-1f, 100))
        assertEquals(AccuracyBand.INSUFFICIENT, GpsPolicy.band(Float.NaN, 100))
        assertEquals(AccuracyBand.INSUFFICIENT, GpsPolicy.band(Float.POSITIVE_INFINITY, 100))
    }
}
