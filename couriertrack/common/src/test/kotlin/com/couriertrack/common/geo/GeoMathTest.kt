package com.couriertrack.common.geo

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class GeoMathTest {

    @Test
    fun `coordinates are validated including placeholder 0,0`() {
        assertTrue(GeoMath.isValidCoordinate(37.9838, 23.7275))
        assertTrue(GeoMath.isValidCoordinate(-90.0, 180.0))
        assertFalse(GeoMath.isValidCoordinate(0.0, 0.0))
        assertFalse(GeoMath.isValidCoordinate(91.0, 23.7))
        assertFalse(GeoMath.isValidCoordinate(37.9, -181.0))
        assertFalse(GeoMath.isValidCoordinate(Double.NaN, 23.7))
        assertFalse(GeoMath.isValidCoordinate(37.9, Double.POSITIVE_INFINITY))
    }

    @Test
    fun `haversine returns zero for identical points`() {
        assertEquals(0.0, GeoMath.haversineMeters(37.9838, 23.7275, 37.9838, 23.7275), 0.001)
    }

    @Test
    fun `haversine matches known distance`() {
        // Syntagma -> Acropolis (Athens) is about 1.3-1.4 km in a straight line.
        val distance = GeoMath.haversineMeters(37.9755, 23.7348, 37.9715, 23.7267)
        assertTrue("distance was $distance", distance in 700.0..1000.0)

        // One degree of latitude is roughly 111.19 km.
        val oneDegree = GeoMath.haversineMeters(0.0, 10.0, 1.0, 10.0)
        assertEquals(111_195.0, oneDegree, 200.0)
    }

    @Test
    fun `duplicate detection requires a previous point`() {
        assertFalse(GeoMath.isDuplicate(null, null, 37.98, 23.72))
        assertTrue(GeoMath.isDuplicate(37.9838, 23.7275, 37.9838, 23.7275))
        assertTrue(GeoMath.isDuplicate(37.9838, 23.7275, 37.983805, 23.727505))
        assertFalse(GeoMath.isDuplicate(37.9838, 23.7275, 37.9848, 23.7285))
    }
}
