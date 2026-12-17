package com.couriertrack.data.repository

import com.couriertrack.common.geo.GeoMath
import com.couriertrack.common.result.AppError
import com.couriertrack.common.result.AppResult
import com.couriertrack.common.result.ErrorCode
import com.couriertrack.common.result.map
import com.couriertrack.common.sync.SyncPolicy
import com.couriertrack.common.time.TimeProvider
import com.couriertrack.data.remote.TrackingRemoteDataSource
import com.couriertrack.data.store.ActiveSessionStore
import com.couriertrack.domain.device.DeviceIdProvider
import com.couriertrack.data.store.PendingLocationStore
import com.couriertrack.data.store.QueuedLocation
import com.couriertrack.data.store.SessionCache
import com.couriertrack.domain.model.ActiveSession
import com.couriertrack.domain.model.DeliveryPlatform
import com.couriertrack.domain.model.GeoFix
import com.couriertrack.domain.model.LocationAcceptance
import com.couriertrack.domain.model.SessionPage
import com.couriertrack.domain.model.SessionSyncStatus
import com.couriertrack.domain.model.TrackingSession
import com.couriertrack.domain.model.TrackingSnapshot
import com.couriertrack.domain.repository.AuthRepository
import com.couriertrack.domain.repository.SettingsRepository
import com.couriertrack.domain.repository.SyncScheduler
import com.couriertrack.domain.repository.TrackingRepository
import com.couriertrack.domain.repository.TrackingRuntimeStateStore
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Single source of truth for tracking:
 * - start/end session lifecycle (only one session at a time)
 * - strict fix validation + duplicate suppression
 * - durable offline queue with ordered, backoff-controlled transmission
 * - session history with offline cache fallback
 *
 * Deliberately free of Android imports so it can be unit-tested on the JVM.
 */
@Singleton
class TrackingRepositoryImpl @Inject constructor(
    private val remote: TrackingRemoteDataSource,
    private val pendingStore: PendingLocationStore,
    private val activeSessionStore: ActiveSessionStore,
    private val sessionCache: SessionCache,
    private val runtimeState: TrackingRuntimeStateStore,
    private val authRepository: AuthRepository,
    private val settingsRepository: SettingsRepository,
    private val syncScheduler: SyncScheduler,
    private val deviceIdProvider: DeviceIdProvider,
    private val timeProvider: TimeProvider,
) : TrackingRepository {

    private val sessionMutex = Mutex()
    private val queueMutex = Mutex()
    private val syncMutex = Mutex()

    override fun observeSnapshot(): Flow<TrackingSnapshot> = combine(
        activeSessionStore.activeSession,
        pendingStore.observePendingCount(),
        runtimeState.state,
        activeSessionStore.lastSyncedAtMs,
    ) { session, pending, runtime, lastSynced ->
        TrackingSnapshot(
            session = session,
            queuedLocations = pending,
            runtime = runtime,
            lastSyncedAtMs = lastSynced,
        )
    }.distinctUntilChanged()

    override fun observeCachedSessions(): Flow<List<TrackingSession>> = sessionCache.observeAll()

    override suspend fun activeSessionOnce(): ActiveSession? =
        activeSessionStore.current()?.takeIf { it.endRequestedAtMs == null }

    override suspend fun storedSession(): ActiveSession? = activeSessionStore.current()

    override suspend fun startSession(platform: DeliveryPlatform): AppResult<ActiveSession> =
        sessionMutex.withLock {
            val existing = activeSessionStore.current()
            if (existing != null) {
                return@withLock AppResult.Failure(AppError(ErrorCode.SESSION_ALREADY_ACTIVE))
            }
            val courierId = authRepository.currentCourierId()
                ?: return@withLock AppResult.Failure(AppError(ErrorCode.LOGIN_REQUIRED))
            val deviceId = deviceIdProvider.deviceId()
            when (val started = remote.startSession(platform, deviceId)) {
                is AppResult.Failure -> started
                is AppResult.Success -> {
                    val now = timeProvider.now()
                    val session = ActiveSession(
                        sessionId = started.data.sessionId,
                        platform = platform,
                        courierId = courierId,
                        startedAtMs = started.data.startedAtMs ?: now,
                        endRequestedAtMs = null,
                    )
                    activeSessionStore.start(session)
                    runtimeState.reset()
                    syncScheduler.ensurePeriodicSync()
                    AppResult.Success(session)
                }
            }
        }

    override suspend fun endSession(): AppResult<Unit> {
        val pending = sessionMutex.withLock {
            val current = activeSessionStore.current()
            when {
                current == null -> null
                current.endRequestedAtMs != null -> current
                else -> activeSessionStore.markEndRequested(timeProvider.now())
            }
        } ?: return AppResult.Success(Unit)
        // Locations must be flushed before telling the server the session ended so no
        // trailing points are rejected against an ended session.
        val flush = syncMutex.withLock { flushPendingLocked() }
        if (flush is AppResult.Failure) return flush
        return syncMutex.withLock {
            if (pendingStore.pendingBatch(1).isNotEmpty()) {
                // Records are still waiting for their retry backoff; confirming the end now
                // would make the server reject those trailing points, so defer confirmation.
                cachePendingEnd(pending)
                syncScheduler.scheduleRetry()
                AppResult.Failure(AppError(ErrorCode.LOCATION_TRANSMISSION_FAILED))
            } else {
                confirmPendingEndLocked(pending)
            }
        }
    }

    override suspend fun endPendingSessionIfNeeded(): AppResult<Unit> = syncMutex.withLock {
        endPendingLocked()
    }

    override suspend fun syncPendingNow(): AppResult<Unit> = syncMutex.withLock {
        val flush = flushPendingLocked()
        if (flush is AppResult.Failure) return@withLock flush
        // Queued records still in backoff: keep the pending end for the next retry.
        if (pendingStore.pendingBatch(1).isNotEmpty()) return@withLock AppResult.Success(Unit)
        endPendingLocked()
    }

    override suspend fun submitLocation(fix: GeoFix): AppResult<LocationAcceptance> {
        if (!GeoMath.isValidCoordinate(fix.latitude, fix.longitude)) {
            return AppResult.Failure(AppError(ErrorCode.INVALID_LOCATION))
        }
        val settings = settingsRepository.current()
        if (!fix.accuracyMeters.isFinite() || fix.accuracyMeters <= 0f ||
            fix.accuracyMeters > settings.minAccuracyMeters
        ) {
            return AppResult.Failure(AppError(ErrorCode.INSUFFICIENT_ACCURACY))
        }
        val timestamp = if (fix.timestampMs > 0L) fix.timestampMs else timeProvider.now()
        val normalizedFix = fix.copy(timestampMs = timestamp)

        val outcome = queueMutex.withLock {
            val session = activeSessionStore.current()
            if (session == null || session.isEndPending) return@withLock SubmitOutcome.NO_SESSION

            val prevLat = session.lastQueuedLatitude
            val prevLng = session.lastQueuedLongitude
            val prevAt = session.lastQueuedAtMs
            val distance = if (prevLat != null && prevLng != null) {
                GeoMath.haversineMeters(prevLat, prevLng, fix.latitude, fix.longitude)
            } else null
            val elapsed = if (prevAt != null) timestamp - prevAt else null
            if (prevLat != null && prevLng != null && SyncPolicy.isDuplicate(distance, elapsed)) {
                return@withLock SubmitOutcome.DUPLICATE
            }

            pendingStore.enqueue(
                QueuedLocation(
                    sessionId = session.sessionId,
                    courierId = session.courierId,
                    platform = session.platform,
                    fix = normalizedFix,
                ),
            )
            activeSessionStore.recordAcceptedLocation(
                latitude = fix.latitude,
                longitude = fix.longitude,
                atMs = timestamp,
                distanceDeltaMeters = distance ?: 0.0,
            )
            SubmitOutcome.QUEUED
        }

        return when (outcome) {
            SubmitOutcome.NO_SESSION -> AppResult.Failure(AppError(ErrorCode.NO_ACTIVE_SESSION))
            SubmitOutcome.DUPLICATE -> AppResult.Success(LocationAcceptance.DUPLICATE_SKIPPED)
            SubmitOutcome.QUEUED -> {
                // Transmission failure never loses the fix: it stays in the offline queue
                // and a retry is scheduled by flushPendingLocked.
                flushPending()
                AppResult.Success(LocationAcceptance.QUEUED)
            }
        }
    }

    override suspend fun getSessionHistory(
        page: Int,
        pageSize: Int,
        forceRefresh: Boolean,
    ): AppResult<SessionPage> {
        val safePage = page.coerceAtLeast(1)
        val safeSize = pageSize.coerceIn(1, 100)
        when (val remoteResult = remote.fetchSessions(safePage, safeSize)) {
            is AppResult.Success -> {
                sessionCache.upsertAll(remoteResult.data.items)
                val localPending = if (safePage == 1) {
                    sessionCache.nonSynced().filter { local ->
                        remoteResult.data.items.none { it.sessionId == local.sessionId } &&
                            local.syncStatus != SessionSyncStatus.SYNCED
                    }
                } else {
                    emptyList()
                }
                val merged = (localPending + remoteResult.data.items)
                    .distinctBy { it.sessionId }
                    .sortedByDescending { it.startedAtMs }
                return AppResult.Success(
                    SessionPage(
                        items = merged,
                        page = safePage,
                        pageSize = safeSize,
                        hasMore = remoteResult.data.hasMore,
                        fromCache = false,
                    ),
                )
            }

            is AppResult.Failure -> {
                val offset = (safePage - 1) * safeSize
                val cached = sessionCache.cachedPage(offset, safeSize)
                if (cached.isEmpty() && safePage == 1) return remoteResult
                val total = sessionCache.count()
                return AppResult.Success(
                    SessionPage(
                        items = cached,
                        page = safePage,
                        pageSize = safeSize,
                        hasMore = offset + cached.size < total,
                        fromCache = true,
                        warning = remoteResult.error.code,
                    ),
                )
            }
        }
    }

    // --- internals ---

    private suspend fun flushPending(): AppResult<Unit> = syncMutex.withLock { flushPendingLocked() }

    /**
     * Sends due queued records strictly in chronological order. On the first retryable
     * failure we stop (preserving order), mark backoff and schedule a retry. Permanently
     * rejected records are flagged, kept on disk and skipped so they don't block the queue.
     */
    private suspend fun flushPendingLocked(): AppResult<Unit> {
        while (true) {
            val batch = pendingStore.pendingBatch(BATCH_SIZE)
            if (batch.isEmpty()) return AppResult.Success(Unit)
            val now = timeProvider.now()
            var attempted = 0
            for (item in batch) {
                if (!SyncPolicy.isDue(item.lastAttemptAtMs, item.retryCount, now)) {
                    return AppResult.Success(Unit)
                }
                attempted++
                when (val result = remote.sendLocation(item.toPayload())) {
                    is AppResult.Success -> {
                        pendingStore.delete(listOf(item.id))
                        activeSessionStore.setLastSyncedAt(now)
                    }

                    is AppResult.Failure -> {
                        val code = result.error.code
                        if (SyncPolicy.isRetryable(code)) {
                            pendingStore.markFailure(item.id, item.retryCount + 1, now)
                            syncScheduler.scheduleRetry()
                            return result
                        } else {
                            pendingStore.markRejected(item.id, code.name)
                            runtimeState.setLastError(code)
                        }
                    }
                }
            }
            if (attempted == 0) return AppResult.Success(Unit)
        }
    }

    private suspend fun endPendingLocked(): AppResult<Unit> {
        val session = activeSessionStore.current() ?: return AppResult.Success(Unit)
        if (session.endRequestedAtMs == null) return AppResult.Success(Unit)
        return confirmPendingEndLocked(session)
    }

    private suspend fun confirmPendingEndLocked(session: ActiveSession): AppResult<Unit> {
        val requestedEndAt = session.endRequestedAtMs ?: return AppResult.Success(Unit)
        return when (val result = remote.endSession(session.sessionId)) {
            is AppResult.Success -> {
                finalizeEndedSession(session, requestedEndAt, SessionSyncStatus.SYNCED)
                AppResult.Success(Unit)
            }

            is AppResult.Failure -> {
                if (result.error.code == ErrorCode.SESSION_EXPIRED) {
                    // The backend already considers this session ended.
                    finalizeEndedSession(session, requestedEndAt, SessionSyncStatus.SYNCED)
                    AppResult.Success(Unit)
                } else {
                    cachePendingEnd(session, requestedEndAt)
                    runtimeState.setLastError(result.error.code)
                    if (SyncPolicy.isRetryable(result.error.code)) {
                        syncScheduler.scheduleRetry()
                    }
                    result
                }
            }
        }
    }

    /** Records the locally requested end while backend confirmation is still outstanding. */
    private suspend fun cachePendingEnd(session: ActiveSession, endedAtMs: Long? = session.endRequestedAtMs) {
        val resolvedEnd = endedAtMs ?: return
        sessionCache.upsert(
            TrackingSession(
                sessionId = session.sessionId,
                platform = session.platform,
                startedAtMs = session.startedAtMs,
                endedAtMs = resolvedEnd,
                durationMs = (resolvedEnd - session.startedAtMs).coerceAtLeast(0L),
                distanceMeters = session.distanceMeters,
                syncStatus = SessionSyncStatus.PENDING_SYNC,
                courierId = session.courierId,
            ),
        )
    }

    private suspend fun finalizeEndedSession(
        session: ActiveSession,
        endedAtMs: Long,
        status: SessionSyncStatus,
    ) {
        sessionCache.upsert(
            TrackingSession(
                sessionId = session.sessionId,
                platform = session.platform,
                startedAtMs = session.startedAtMs,
                endedAtMs = endedAtMs,
                durationMs = (endedAtMs - session.startedAtMs).coerceAtLeast(0L),
                distanceMeters = session.distanceMeters,
                syncStatus = status,
                courierId = session.courierId,
            ),
        )
        activeSessionStore.clear()
        runtimeState.reset()
    }

    private enum class SubmitOutcome { QUEUED, DUPLICATE, NO_SESSION }

    private companion object {
        const val BATCH_SIZE = 50
    }
}
