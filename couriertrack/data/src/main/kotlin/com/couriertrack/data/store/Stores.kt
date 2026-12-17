package com.couriertrack.data.store

import com.couriertrack.data.remote.RemoteLocationPayload
import com.couriertrack.database.dao.PendingLocationDao
import com.couriertrack.database.entity.PendingLocationEntity
import com.couriertrack.domain.model.ActiveSession
import com.couriertrack.domain.model.DeliveryPlatform
import com.couriertrack.domain.model.GeoFix
import com.couriertrack.domain.model.SessionSyncStatus
import com.couriertrack.domain.model.TrackingSession
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

/** Pure Kotlin queued GPS record (persisted through Room). */
data class QueuedLocation(
    val id: Long = 0,
    val sessionId: String,
    val courierId: String,
    val platform: DeliveryPlatform,
    val fix: GeoFix,
    val retryCount: Int = 0,
    val lastAttemptAtMs: Long? = null,
    val rejected: Boolean = false,
    val rejectionReason: String? = null,
) {
    fun toPayload(): RemoteLocationPayload = RemoteLocationPayload(
        sessionId = sessionId,
        courierId = courierId,
        platform = platform,
        fix = fix,
    )
}

interface PendingLocationStore {
    suspend fun enqueue(location: QueuedLocation): Long
    suspend fun pendingBatch(limit: Int): List<QueuedLocation>
    suspend fun markFailure(id: Long, retryCount: Int, attemptedAtMs: Long)
    suspend fun markRejected(id: Long, reason: String)
    suspend fun delete(ids: List<Long>)
    fun observePendingCount(): Flow<Int>
    suspend fun clear()
}

@Singleton
class RoomPendingLocationStore @Inject constructor(
    private val dao: PendingLocationDao,
) : PendingLocationStore {

    override suspend fun enqueue(location: QueuedLocation): Long =
        dao.insert(location.toEntity())

    override suspend fun pendingBatch(limit: Int): List<QueuedLocation> =
        dao.pendingBatch(limit).map { it.toModel() }

    override suspend fun markFailure(id: Long, retryCount: Int, attemptedAtMs: Long) =
        dao.markFailure(id, retryCount, attemptedAtMs)

    override suspend fun markRejected(id: Long, reason: String) =
        dao.markRejected(id, reason)

    override suspend fun delete(ids: List<Long>) {
        if (ids.isNotEmpty()) dao.deleteByIds(ids)
    }

    override fun observePendingCount(): Flow<Int> = dao.observePendingCount()

    override suspend fun clear() = dao.clear()

    private fun QueuedLocation.toEntity(): PendingLocationEntity = PendingLocationEntity(
        id = id,
        sessionId = sessionId,
        courierId = courierId,
        platform = platform.apiValue,
        latitude = fix.latitude,
        longitude = fix.longitude,
        accuracy = fix.accuracyMeters.toDouble(),
        speed = fix.speedMps?.toDouble(),
        bearing = fix.bearingDeg?.toDouble(),
        altitude = fix.altitudeMeters,
        timestampMs = fix.timestampMs,
        retryCount = retryCount,
        lastAttemptAtMs = lastAttemptAtMs,
        rejected = rejected,
        rejectionReason = rejectionReason,
    )

    private fun PendingLocationEntity.toModel(): QueuedLocation = QueuedLocation(
        id = id,
        sessionId = sessionId,
        courierId = courierId,
        platform = DeliveryPlatform.fromApiValue(platform) ?: DeliveryPlatform.OTHER,
        fix = GeoFix(
            latitude = latitude,
            longitude = longitude,
            accuracyMeters = accuracy.toFloat(),
            speedMps = speed?.toFloat(),
            bearingDeg = bearing?.toFloat(),
            altitudeMeters = altitude,
            timestampMs = timestampMs,
        ),
        retryCount = retryCount,
        lastAttemptAtMs = lastAttemptAtMs,
        rejected = rejected,
        rejectionReason = rejectionReason,
    )
}

/** Persistence boundary for the single active tracking session. */
interface ActiveSessionStore {
    val activeSession: Flow<ActiveSession?>
    val lastSyncedAtMs: Flow<Long?>
    suspend fun current(): ActiveSession?
    suspend fun start(session: ActiveSession)
    suspend fun markEndRequested(requestedAtMs: Long): ActiveSession?
    suspend fun recordAcceptedLocation(
        latitude: Double,
        longitude: Double,
        atMs: Long,
        distanceDeltaMeters: Double,
    ): ActiveSession?
    suspend fun clear()
    suspend fun clearAll()
    suspend fun setLastSyncedAt(atMs: Long)
}

interface SessionCache {
    suspend fun upsert(session: TrackingSession)
    suspend fun upsertAll(sessions: List<TrackingSession>)
    suspend fun cachedPage(offset: Int, limit: Int): List<TrackingSession>
    suspend fun nonSynced(): List<TrackingSession>
    fun observeAll(): Flow<List<TrackingSession>>
    suspend fun count(): Int
    suspend fun clear()
}

@Singleton
class RoomSessionCache @Inject constructor(
    private val dao: com.couriertrack.database.dao.SessionDao,
) : SessionCache {

    override suspend fun upsert(session: TrackingSession) = dao.upsert(session.toEntity())

    override suspend fun upsertAll(sessions: List<TrackingSession>) {
        if (sessions.isNotEmpty()) dao.upsertAll(sessions.map { it.toEntity() })
    }

    override suspend fun cachedPage(offset: Int, limit: Int): List<TrackingSession> =
        dao.page(offset, limit).map { it.toModel() }

    override suspend fun nonSynced(): List<TrackingSession> = dao.nonSynced().map { it.toModel() }

    override fun observeAll(): Flow<List<TrackingSession>> = dao.observeAll().map { list -> list.map { it.toModel() } }

    override suspend fun count(): Int = dao.count()

    override suspend fun clear() = dao.clear()

    private fun TrackingSession.toEntity() = com.couriertrack.database.entity.CachedSessionEntity(
        sessionId = sessionId,
        platform = platform.apiValue,
        startedAtMs = startedAtMs,
        endedAtMs = endedAtMs,
        durationMs = durationMs,
        distanceMeters = distanceMeters,
        syncStatus = syncStatus.name,
        courierId = courierId,
    )

    private fun com.couriertrack.database.entity.CachedSessionEntity.toModel() = TrackingSession(
        sessionId = sessionId,
        platform = DeliveryPlatform.fromApiValue(platform) ?: DeliveryPlatform.OTHER,
        startedAtMs = startedAtMs,
        endedAtMs = endedAtMs,
        durationMs = durationMs,
        distanceMeters = distanceMeters,
        syncStatus = runCatching { SessionSyncStatus.valueOf(syncStatus) }.getOrDefault(SessionSyncStatus.SYNCED),
        courierId = courierId,
    )
}

interface DeviceIdProvider {
    suspend fun deviceId(): String
}
