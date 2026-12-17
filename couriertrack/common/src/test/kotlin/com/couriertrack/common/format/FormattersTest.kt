package com.couriertrack.common.format

import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FormattersTest {

    @Test
    fun `duration is formatted as HH MM SS and clamps negatives`() {
        assertEquals("00:00:00", Formatters.formatDuration(-5000))
        assertEquals("00:00:00", Formatters.formatDuration(999))
        assertEquals("00:00:05", Formatters.formatDuration(5_000))
        assertEquals("01:01:01", Formatters.formatDuration(3_661_000))
        assertEquals("25:00:00", Formatters.formatDuration(25 * 3_600_000L))
    }

    @Test
    fun `distance switches from meters to kilometers`() {
        assertEquals("0 m", Formatters.formatDistance(-10.0))
        assertEquals("999 m", Formatters.formatDistance(999.4))
        assertEquals("1.00 km", Formatters.formatDistance(1000.0))
        assertEquals("2.50 km", Formatters.formatDistance(2500.0))
    }

    @Test
    fun `speed handles null invalid and kmh conversion`() {
        assertEquals("—", Formatters.formatSpeed(null))
        assertEquals("—", Formatters.formatSpeed(Float.NaN))
        assertEquals("—", Formatters.formatSpeed(-1f))
        assertEquals("0.0 km/h", Formatters.formatSpeed(0f))
        assertEquals("36.0 km/h", Formatters.formatSpeed(10f))
    }

    @Test
    fun `accuracy and coordinates use stable formatting`() {
        assertEquals("±12 m", Formatters.formatAccuracy(12.4f))
        assertEquals("37.98380", Formatters.formatCoordinate(37.9838))
        assertEquals("-0.12750", Formatters.formatCoordinate(-0.1275))
    }

    @Test
    fun `iso conversion round trips in UTC`() {
        val epoch = 1_700_000_000_000L
        val iso = Formatters.epochMillisToIsoUtc(epoch)
        assertEquals("2023-11-14T22:13:20Z", iso)
        assertEquals(epoch, Formatters.parseIsoToEpochMillis(iso))
        assertEquals(epoch, Formatters.parseIsoToEpochMillis("2023-11-15T00:13:20+02:00"))
        assertNull(Formatters.parseIsoToEpochMillis(null))
        assertNull(Formatters.parseIsoToEpochMillis("not-a-date"))
    }

    @Test
    fun `date time format uses provided locale`() {
        val epoch = 1_700_000_000_000L
        val formatted = Formatters.formatDateTime(epoch, Locale.US)
        // Format: "dd MMM yyyy, HH:mm" — day/month/year presence, exact hour depends on default zone.
        assertEquals(true, Regex("""\d{2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}""").matches(formatted))
    }
}
