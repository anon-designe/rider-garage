package com.couriertrack.common.geo

import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

object GeoMath {
    private const val EARTH_RADIUS_METERS = 6_371_000.0

    fun isValidLatitude(latitude: Double): Boolean = latitude in -90.0..90.0 && latitude.isFinite()

    fun isValidLongitude(longitude: Double): Boolean = longitude in -180.0..180.0 && longitude.isFinite()

    /** Rejects placeholder coordinates such as (0, 0) reported before a GPS fix. */
    fun isValidCoordinate(latitude: Double, longitude: Double): Boolean =
        isValidLatitude(latitude) &&
            isValidLongitude(longitude) &&
            !(latitude == 0.0 && longitude == 0.0)

    fun haversineMeters(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
        val dLat = Math.toRadians(lat2 - lat1)
        val dLng = Math.toRadians(lng2 - lng1)
        val a = sin(dLat / 2).pow(2) +
            cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLng / 2).pow(2)
        val c = 2 * asin(sqrt(a.coerceIn(0.0, 1.0)))
        return EARTH_RADIUS_METERS * c
    }

    /** True when a new sample is too close to the previous accepted point to be useful. */
    fun isDuplicate(previousLat: Double?, previousLng: Double?, lat: Double, lng: Double, thresholdMeters: Double = 1.5): Boolean {
        if (previousLat == null || previousLng == null) return false
        return haversineMeters(previousLat, previousLng, lat, lng) < thresholdMeters
    }
}
