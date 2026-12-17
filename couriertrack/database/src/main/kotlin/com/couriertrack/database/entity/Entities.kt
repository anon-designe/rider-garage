package com.couriertrack.database.entity

import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * Offline queue of GPS fixes waiting for server confirmation.
 * Rows are kept until the backend confirms receipt; rejected rows are preserved (flagged)
 * instead of silently deleted so no location is falsely treated as delivered.
 */
@Entity(tableName = "pending_locations")
data class PendingLocationEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val sessionId: String,
    val courierId: String,
    val platform: String,
    val latitude: Double,
    val longitude: Double,
    val accuracy: Double,
    val speed: Double?,
    val bearing: Double?,
    val altitude: Double?,
    val timestampMs: Long,
    val retryCount: Int = 0,
    val lastAttemptAtMs: Long? = null,
    val rejected: Boolean = false,
    val rejectionReason: String? = null,
)

@Entity(tableName = "cached_sessions")
data class CachedSessionEntity(
    @PrimaryKey val sessionId: String,
    val platform: String,
    val startedAtMs: Long,
    val endedAtMs: Long?,
    val durationMs: Long?,
    val distanceMeters: Double?,
    val syncStatus: String,
    val courierId: String?,
)
