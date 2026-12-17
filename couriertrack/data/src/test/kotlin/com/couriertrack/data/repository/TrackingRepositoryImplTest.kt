package com.couriertrack.data.repository

import com.couriertrack.common.result.AppError
import com.couriertrack.common.result.AppResult
import com.couriertrack.common.result.ErrorCode
import com.couriertrack.common.time.TimeProvider
import com.couriertrack.data.remote.RemoteLocationPayload
import com.couriertrack.data.remote.RemoteSessionPage
import com.couriertrack.data.remote.RemoteStartSessionInfo
import com.couriertrack.data.remote.TrackingRemoteDataSource
import com.couriertrack.data.store.ActiveSessionStore
import com.couriertrack.domain.device.DeviceIdProvider
import com.couriertrack.data.store.PendingLocationStore
import com.couriertrack.data.store.QueuedLocation
import com.couriertrack.data.store.SessionCache
import com.couriertrack.domain.model.ActiveSession
import com.couriertrack.domain.model.AppLanguage
import com.couriertrack.domain.model.AppSettings
import com.couriertrack.domain.model.CourierProfile
import com.couriertrack.domain.model.DeliveryPlatform
import com.couriertrack.domain.model.GeoFix
import com.couriertrack.domain.model.LocationAcceptance
import com.couriertrack.domain.model.SessionSyncStatus
import com.couriertrack.domain.model.ThemeMode
import com.couriertrack.domain.model.TrackingRuntimeState
import com.couriertrack.domain.model.TrackingSession
import com.couriertrack.domain.repository.AuthRepository
import com.couriertrack.domain.repository.SettingsRepository
import com.couriertrack.domain.repository.SyncScheduler
import com.couriertrack.domain.repository.TrackingRuntimeStateStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TrackingRepositoryImplTest {

    private class FakeTime(var now: Long = 1_000_000L) : TimeProvider {
        override fun now(): Long = now
    }

    private class FakeRemote : TrackingRemoteDataSource {
        val events = mutableListOf<String>()
        val sentLocations = mutableListOf<RemoteLocationPayload>()
        var startResult: AppResult<RemoteStartSessionInfo> =
            AppResult.Success(RemoteStartSessionInfo("s-1", 1_000_000L))
        var locationHandler: (RemoteLocationPayload) -> AppResult<Unit> = {
            events += "location:${it.fix.latitude}"
            AppResult.Success(Unit)
        }
        var endHandler: (String) -> AppResult<Unit> = {
            events += "end:$it"
            AppResult.Success(Unit)
        }
        var historyResult: AppResult<RemoteSessionPage> =
            AppResult.Failure(AppError(ErrorCode.NETWORK_UNAVAILABLE))
        var historyCalls = 0

        override suspend fun startSession(platform: DeliveryPlatform, deviceId: String): AppResult<RemoteStartSessionInfo> {
            events += "start:${platform.apiValue}:$deviceId"
            return startResult
        }

        override suspend fun sendLocation(payload: RemoteLocationPayload): AppResult<Unit> {
            sentLocations += payload
            return locationHandler(payload)
        }

        override suspend fun endSession(sessionId: String): AppResult<Unit> = endHandler(sessionId)

        override suspend fun fetchSessions(page: Int, pageSize: Int): AppResult<RemoteSessionPage> {
            historyCalls++
            return historyResult
        }
    }

    private class FakePendingStore : PendingLocationStore {
        val items = mutableListOf<QueuedLocation>()
        val deleted = mutableListOf<List<Long>>()
        private var nextId = 1L
        private val count = MutableStateFlow(0)
        var clearCalls = 0

        override suspend fun enqueue(location: QueuedLocation): Long {
            val id = nextId++
            items += location.copy(id = id)
            count.value = items.count { !it.rejected }
            return id
        }

        override suspend fun pendingBatch(limit: Int): List<QueuedLocation> =
            items.filter { !it.rejected }.sortedBy { it.id }.take(limit)

        override suspend fun markFailure(id: Long, retryCount: Int, attemptedAtMs: Long) {
            val index = items.indexOfFirst { it.id == id }
            if (index >= 0) items[index] = items[index].copy(retryCount = retryCount, lastAttemptAtMs = attemptedAtMs)
        }

        override suspend fun markRejected(id: Long, reason: String) {
            val index = items.indexOfFirst { it.id == id }
            if (index >= 0) items[index] = items[index].copy(rejected = true, rejectionReason = reason)
            count.value = items.count { !it.rejected }
        }

        override suspend fun delete(ids: List<Long>) {
            deleted += ids
            items.removeAll { it.id in ids }
            count.value = items.count { !it.rejected }
        }

        override fun observePendingCount(): Flow<Int> = count

        override suspend fun clear() {
            clearCalls++
            items.clear()
            count.value = 0
        }
    }

    private class FakeActiveSessionStore : ActiveSessionStore {
        private val session = MutableStateFlow<ActiveSession?>(null)
        private val lastSynced = MutableStateFlow<Long?>(null)
        override val activeSession: Flow<ActiveSession?> = session
        override val lastSyncedAtMs: Flow<Long?> = lastSynced

        override suspend fun current(): ActiveSession? = session.value

        override suspend fun start(session: ActiveSession) {
            this.session.value = session
        }

        override suspend fun markEndRequested(requestedAtMs: Long): ActiveSession? {
            val current = session.value ?: return null
            if (current.endRequestedAtMs != null) return current
            val updated = current.copy(endRequestedAtMs = requestedAtMs)
            session.value = updated
            return updated
        }

        override suspend fun recordAcceptedLocation(
            latitude: Double,
            longitude: Double,
            atMs: Long,
            distanceDeltaMeters: Double,
        ): ActiveSession? {
            val current = session.value ?: return null
            if (current.endRequestedAtMs != null) return null
            val updated = current.copy(
                distanceMeters = current.distanceMeters + distanceDeltaMeters,
                lastQueuedLatitude = latitude,
                lastQueuedLongitude = longitude,
                lastQueuedAtMs = atMs,
            )
            session.value = updated
            return updated
        }

        override suspend fun clear() {
            session.value = null
        }

        override suspend fun clearAll() {
            session.value = null
            lastSynced.value = null
        }

        override suspend fun setLastSyncedAt(atMs: Long) {
            lastSynced.value = atMs
        }
    }

    private class FakeSessionCache : SessionCache {
        val upserted = mutableListOf<TrackingSession>()
        val store = linkedMapOf<String, TrackingSession>()
        var clearCalls = 0

        override suspend fun upsert(session: TrackingSession) {
            upserted += session
            val existing = store[session.sessionId]
            // Keep the most advanced sync state for the same session unless explicitly overwritten.
            store[session.sessionId] = if (existing?.syncStatus == SessionSyncStatus.SYNCED) existing else session
        }

        override suspend fun upsertAll(sessions: List<TrackingSession>) {
            sessions.forEach { upsert(it) }
        }

        override suspend fun cachedPage(offset: Int, limit: Int): List<TrackingSession> =
            store.values
                .sortedWith(compareByDescending<TrackingSession> { it.startedAtMs }.thenBy { it.sessionId })
                .drop(offset)
                .take(limit)

        override suspend fun nonSynced(): List<TrackingSession> =
            store.values.filter { it.syncStatus != SessionSyncStatus.SYNCED }

        override fun observeAll(): Flow<List<TrackingSession>> = MutableStateFlow(store.values.toList())

        override suspend fun count(): Int = store.size

        override suspend fun clear() {
            clearCalls++
            store.clear()
        }
    }

    private class FakeRuntimeState : TrackingRuntimeStateStore {
        private val _state = MutableStateFlow(TrackingRuntimeState())
        override val state: StateFlow<TrackingRuntimeState> = _state.asStateFlow()
        var resets = 0
        override fun setServiceRunning(running: Boolean) = Unit
        override fun setGpsEnabled(enabled: Boolean) = Unit
        override fun setLastFix(fix: GeoFix?) = Unit
        override fun setGpsStatus(status: com.couriertrack.domain.model.GpsSignalStatus) = Unit
        override fun setCurrentAccuracy(accuracyMeters: Float?) = Unit
        override fun setLastError(code: ErrorCode?) {
            _state.value = _state.value.copy(lastError = code)
        }

        override fun reset() {
            resets++
            _state.value = TrackingRuntimeState()
        }
    }

    private class FakeAuth(var courierId: String? = "courier-1") : AuthRepository {
        override suspend fun isAuthenticated(): Boolean = courierId != null
        override suspend fun refreshSessionIfNeeded(): Boolean = courierId != null
        override suspend fun login(identifier: String, password: String, rememberMe: Boolean): AppResult<CourierProfile> =
            AppResult.Failure(AppError(ErrorCode.UNKNOWN))
        override suspend fun pairWithAppId(appId: String): AppResult<CourierProfile> =
            AppResult.Failure(AppError(ErrorCode.UNKNOWN))
        override suspend fun autoLink(deviceId: String): AppResult<CourierProfile> =
            AppResult.Failure(AppError(ErrorCode.UNKNOWN))
        override suspend fun logout() = Unit
        override suspend fun currentCourierId(): String? = courierId
        override suspend fun currentProfile(): CourierProfile? = courierId?.let { CourierProfile(id = it, name = "Nikos") }
        override fun observeProfile(): Flow<CourierProfile?> = MutableStateFlow(
            courierId?.let { CourierProfile(id = it, name = "Nikos") },
        )
        override val sessionExpiredEvents: Flow<Unit> = MutableStateFlow(Unit).map { }
    }

    private class FakeSettings : SettingsRepository {
        private val state = MutableStateFlow(AppSettings())
        override val settings: Flow<AppSettings> = state
        override suspend fun current(): AppSettings = state.value
        override suspend fun setLanguage(language: AppLanguage) = Unit
        override suspend fun setTheme(theme: ThemeMode) = Unit
        override suspend fun setIntervalSeconds(seconds: Int): Boolean = true
        override suspend fun setMinAccuracyMeters(meters: Int): Boolean = true
        override suspend fun setAutoTrackingEnabled(enabled: Boolean) = Unit
    }

    private class FakeScheduler : SyncScheduler {
        var immediate = 0
        var retry = 0
        var periodic = 0
        override fun scheduleImmediateSync() { immediate++ }
        override fun scheduleRetry() { retry++ }
        override fun ensurePeriodicSync() { periodic++ }
    }

    private class FakeDeviceId : DeviceIdProvider {
        override suspend fun deviceId(): String = "device-abc"
    }

    private class Fixture {
        val time = FakeTime()
        val remote = FakeRemote()
        val pending = FakePendingStore()
        val active = FakeActiveSessionStore()
        val cache = FakeSessionCache()
        val runtime = FakeRuntimeState()
        val auth = FakeAuth()
        val settings = FakeSettings()
        val scheduler = FakeScheduler()
        val deviceId = FakeDeviceId()
        val repository = TrackingRepositoryImpl(
            remote = remote,
            pendingStore = pending,
            activeSessionStore = active,
            sessionCache = cache,
            runtimeState = runtime,
            authRepository = auth,
            settingsRepository = settings,
            syncScheduler = scheduler,
            deviceIdProvider = deviceId,
            timeProvider = time,
        )

        suspend fun start() {
            val result = repository.startSession(DeliveryPlatform.WOLT)
            assertTrue(result is AppResult.Success)
        }
    }

    private fun fix(
        lat: Double = 37.9838,
        lng: Double = 23.7275,
        accuracy: Float = 12f,
        timestampMs: Long = 1_000_000L,
    ) = GeoFix(latitude = lat, longitude = lng, accuracyMeters = accuracy, timestampMs = timestampMs)

    private fun errorCode(result: AppResult<*>): ErrorCode? = (result as? AppResult.Failure)?.error?.code

    // --- start session ---

    @Test
    fun `start session persists the session and schedules periodic sync`() = runTest {
        val f = Fixture()
        val result = f.repository.startSession(DeliveryPlatform.WOLT)
        val session = (result as AppResult.Success).data
        assertEquals("s-1", session.sessionId)
        assertEquals(DeliveryPlatform.WOLT, session.platform)
        assertEquals("courier-1", session.courierId)
        assertEquals(listOf("start:WOLT:device-abc"), f.remote.events)
        assertEquals(1, f.scheduler.periodic)
        assertEquals(session, f.active.current())
    }

    @Test
    fun `start session rejects when one is already active without calling backend`() = runTest {
        val f = Fixture()
        f.start()
        val second = f.repository.startSession(DeliveryPlatform.EFOOD)
        assertEquals(ErrorCode.SESSION_ALREADY_ACTIVE, errorCode(second))
        assertEquals(1, f.remote.events.size)
        // Even a pending-end session blocks a second start until confirmed.
        f.remote.locationHandler = { AppResult.Failure(AppError(ErrorCode.NETWORK_UNAVAILABLE)) }
        f.repository.submitLocation(fix())
        f.repository.endSession()
        assertEquals(
            ErrorCode.SESSION_ALREADY_ACTIVE,
            errorCode(f.repository.startSession(DeliveryPlatform.EFOOD)),
        )
    }

    @Test
    fun `start session propagates backend errors and requires login`() = runTest {
        val f = Fixture()
        f.remote.startResult = AppResult.Failure(AppError(ErrorCode.NETWORK_UNAVAILABLE))
        assertEquals(ErrorCode.NETWORK_UNAVAILABLE, errorCode(f.repository.startSession(DeliveryPlatform.OTHER)))
        assertNull(f.active.current())

        val noAuth = Fixture()
        noAuth.auth.courierId = null
        assertEquals(ErrorCode.LOGIN_REQUIRED, errorCode(noAuth.repository.startSession(DeliveryPlatform.WOLT)))
        assertTrue(noAuth.remote.events.isEmpty())
    }

    // --- submit location ---

    @Test
    fun `submit without active session returns no active session`() = runTest {
        val f = Fixture()
        assertEquals(ErrorCode.NO_ACTIVE_SESSION, errorCode(f.repository.submitLocation(fix())))
    }

    @Test
    fun `invalid coordinates and insufficient accuracy are rejected before queueing`() = runTest {
        val f = Fixture()
        f.start()
        assertEquals(ErrorCode.INVALID_LOCATION, errorCode(f.repository.submitLocation(fix(lat = 0.0, lng = 0.0))))
        assertEquals(ErrorCode.INVALID_LOCATION, errorCode(f.repository.submitLocation(fix(lat = 95.0))))
        assertEquals(ErrorCode.INSUFFICIENT_ACCURACY, errorCode(f.repository.submitLocation(fix(accuracy = 100.1f))))
        assertEquals(ErrorCode.INSUFFICIENT_ACCURACY, errorCode(f.repository.submitLocation(fix(accuracy = 0f))))
        assertTrue(f.pending.items.isEmpty())
        assertTrue(f.remote.sentLocations.isEmpty())
    }

    @Test
    fun `valid fix is queued sent and removed when online`() = runTest {
        val f = Fixture()
        f.start()
        val result = f.repository.submitLocation(fix())
        assertEquals(AppResult.Success(LocationAcceptance.QUEUED), result)
        assertTrue(f.pending.items.isEmpty())
        assertEquals(listOf(1L), f.pending.deleted.single())
        assertEquals(1, f.remote.sentLocations.size)
        assertEquals("courier-1", f.remote.sentLocations.single().courierId)
        assertEquals("s-1", f.remote.sentLocations.single().sessionId)
        assertTrue(f.pending.items.none { it.id == 1L })
    }

    @Test
    fun `duplicate suppression skips close points inside the window and keeps distance`() = runTest {
        val f = Fixture()
        f.start()
        assertEquals(AppResult.Success(LocationAcceptance.QUEUED), f.repository.submitLocation(fix(timestampMs = 1_000_000L)))
        // Same point 5 seconds later -> duplicate
        assertEquals(
            AppResult.Success(LocationAcceptance.DUPLICATE_SKIPPED),
            f.repository.submitLocation(fix(timestampMs = 1_005_000L)),
        )
        assertEquals(1, f.remote.sentLocations.size)
        // Same point after 60 seconds -> accepted
        assertEquals(
            AppResult.Success(LocationAcceptance.QUEUED),
            f.repository.submitLocation(fix(timestampMs = 1_065_000L)),
        )
        assertEquals(2, f.remote.sentLocations.size)
        // Moved far away 5 seconds later -> accepted and distance accumulates (~111m per 0.001 lat)
        assertEquals(
            AppResult.Success(LocationAcceptance.QUEUED),
            f.repository.submitLocation(fix(lat = 37.9848, timestampMs = 1_070_000L)),
        )
        val session = f.active.current()!!
        assertTrue("distance=${session.distanceMeters}", session.distanceMeters in 100.0..125.0)
        assertEquals(3, f.remote.sentLocations.size)
    }

    @Test
    fun `first fix has no previous point so it is never treated as duplicate`() = runTest {
        val f = Fixture()
        f.start()
        f.repository.submitLocation(fix(lat = 37.9838, lng = 23.7275, timestampMs = 0L))
        // Zero timestamp is replaced with current time, still accepted as the first point.
        assertEquals(1, f.remote.sentLocations.size)
        assertNotNull(f.remote.sentLocations.single().fix.timestampMs.takeIf { it == 1_000_000L })
    }

    // --- offline queue & retry ---

    @Test
    fun `offline submission is queued and returns success while scheduling retry`() = runTest {
        val f = Fixture()
        f.start()
        f.remote.locationHandler = { AppResult.Failure(AppError(ErrorCode.NETWORK_UNAVAILABLE)) }

        val result = f.repository.submitLocation(fix())
        assertEquals(AppResult.Success(LocationAcceptance.QUEUED), result)
        val queued = f.pending.items.single()
        assertEquals(1, queued.retryCount)
        assertEquals(1_000_000L, queued.lastAttemptAtMs)
        assertEquals("s-1", queued.sessionId)
        assertTrue(f.pending.deleted.isEmpty())
        assertEquals(1, f.scheduler.retry)
        // The fix is still recorded as the last point for duplicate detection.
        assertEquals(37.9838, f.active.current()!!.lastQueuedLatitude!!, 0.0)
    }

    @Test
    fun `retry backoff prevents resending before the delay elapses`() = runTest {
        val f = Fixture()
        f.start()
        var fail = true
        f.remote.locationHandler = {
            if (fail) AppResult.Failure(AppError(ErrorCode.NETWORK_UNAVAILABLE)) else AppResult.Success(Unit)
        }
        f.repository.submitLocation(fix())
        assertEquals(1, f.remote.sentLocations.size)

        // 3 seconds later: first record is not due yet (retryCount=1 -> 10s backoff).
        f.time.now = 1_003_000L
        fail = false
        assertEquals(AppResult.Success(LocationAcceptance.QUEUED), f.repository.submitLocation(fix(lat = 37.9858, timestampMs = 1_003_000L)))
        assertEquals("no retry before backoff", 1, f.remote.sentLocations.size)

        // Still inside the backoff window.
        f.time.now = 1_008_000L
        assertEquals(AppResult.Success(Unit), f.repository.syncPendingNow())
        assertEquals(1, f.remote.sentLocations.size)

        // 10 seconds after the first attempt the queue is retried in ascending id order.
        f.time.now = 1_010_000L
        assertEquals(AppResult.Success(Unit), f.repository.syncPendingNow())
        assertEquals(3, f.remote.sentLocations.size)
        assertEquals(37.9838, f.remote.sentLocations[1].fix.latitude, 0.0)
        assertEquals(37.9858, f.remote.sentLocations[2].fix.latitude, 0.0)
        assertTrue(f.pending.items.isEmpty())
    }

    @Test
    fun `retryable failure stops the batch and backs off with increasing retry count`() = runTest {
        val f = Fixture()
        f.start()
        f.remote.locationHandler = { AppResult.Failure(AppError(ErrorCode.NETWORK_UNAVAILABLE)) }
        f.repository.submitLocation(fix())
        f.repository.submitLocation(fix(lat = 37.99, timestampMs = 1_050_000L))
        // First failed at 1_000_000; second fix queued and skipped because first isn't due.
        assertEquals(1, f.remote.sentLocations.size)

        f.time.now = 1_010_000L
        f.repository.syncPendingNow()
        // Second attempt of record #1 fails again -> record #2 is not attempted (order preserved).
        assertEquals(2, f.remote.sentLocations.size)
        assertEquals(2, f.pending.items[1].id)
        assertEquals(2, f.pending.items[0].retryCount)
        assertEquals(0, f.pending.items[1].retryCount)
        assertNull(f.pending.items[1].lastAttemptAtMs)

        // retryCount=2 -> next attempt allowed after 20s.
        f.time.now = 1_029_000L
        f.repository.syncPendingNow()
        assertEquals(2, f.remote.sentLocations.size)

        f.time.now = 1_030_000L
        f.remote.locationHandler = { AppResult.Success(Unit) }
        assertEquals(AppResult.Success(Unit), f.repository.syncPendingNow())
        assertTrue(f.pending.items.isEmpty())
        assertEquals(4, f.remote.sentLocations.size)
        assertEquals(37.9838, f.remote.sentLocations[2].fix.latitude, 0.0)
        assertEquals(37.99, f.remote.sentLocations[3].fix.latitude, 0.0)
    }

    @Test
    fun `permanently rejected record is flagged kept and does not block the queue`() = runTest {
        val f = Fixture()
        f.start()
        var first = true
        f.remote.locationHandler = {
            if (first) {
                first = false
                AppResult.Failure(AppError(ErrorCode.VALIDATION))
            } else {
                AppResult.Success(Unit)
            }
        }
        f.repository.submitLocation(fix())
        // The rejected fix stays on disk flagged, runtime state records the error.
        val rejected = f.pending.items.single()
        assertTrue(rejected.rejected)
        assertEquals("VALIDATION", rejected.rejectionReason)
        assertEquals(ErrorCode.VALIDATION, f.runtime.state.value.lastError)
        assertTrue(f.pending.deleted.isEmpty())

        // Next fix is still delivered immediately even though an older rejected record remains.
        assertEquals(AppResult.Success(LocationAcceptance.QUEUED), f.repository.submitLocation(fix(lat = 38.0, timestampMs = 1_010_000L)))
        assertEquals(1, f.pending.items.size)
        assertEquals(1L, f.pending.items.single().id)
        assertTrue(f.pending.items.single().rejected)
        assertEquals(1, f.remote.sentLocations.count { it.fix.latitude == 38.0 })
    }

    // --- end session ---

    @Test
    fun `end session flushes queued locations before calling end and finalizes synced`() = runTest {
        val f = Fixture()
        f.start()
        var offline = true
        f.remote.locationHandler = {
            if (offline) {
                f.remote.events += "location-failed"
                AppResult.Failure(AppError(ErrorCode.NETWORK_UNAVAILABLE))
            } else {
                f.remote.events += "location:ok"
                AppResult.Success(Unit)
            }
        }
        f.repository.submitLocation(fix())
        f.time.now = 1_010_000L
        offline = false

        val result = f.repository.endSession()
        assertEquals(AppResult.Success(Unit), result)

        val endIndex = f.remote.events.indexOf("end:s-1")
        val flushIndex = f.remote.events.lastIndexOf("location:ok")
        assertTrue("flush ($flushIndex) must happen before end ($endIndex)", flushIndex in 0 until endIndex)
        assertNull(f.active.current())
        val history = f.cache.store["s-1"]!!
        assertEquals(SessionSyncStatus.SYNCED, history.syncStatus)
        assertEquals(1_010_000L, history.endedAtMs)
        assertEquals(10_000L, history.durationMs)
        // One reset on start, one on finalization.
        assertEquals(2, f.runtime.resets)
    }

    @Test
    fun `end session records elapsed duration from backend start to end request`() = runTest {
        val f = Fixture()
        f.remote.startResult = AppResult.Success(RemoteStartSessionInfo("s-1", 900_000L))
        f.start()
        f.time.now = 1_200_000L
        assertEquals(AppResult.Success(Unit), f.repository.endSession())
        val history = f.cache.store["s-1"]!!
        assertEquals(1_200_000L, history.endedAtMs)
        assertEquals(300_000L, history.durationMs)
    }

    @Test
    fun `end session with no active session is a no-op success`() = runTest {
        val f = Fixture()
        assertEquals(AppResult.Success(Unit), f.repository.endSession())
        assertTrue(f.remote.events.isEmpty())
        assertTrue(f.cache.upserted.isEmpty())
    }

    @Test
    fun `end session offline keeps session pending and blocks further locations`() = runTest {
        val f = Fixture()
        f.start()
        f.remote.locationHandler = { AppResult.Failure(AppError(ErrorCode.NETWORK_UNAVAILABLE)) }
        f.repository.submitLocation(fix())

        // Flush is deferred because the queued record is still in backoff -> end is never sent yet.
        val result = f.repository.endSession()
        assertEquals(ErrorCode.LOCATION_TRANSMISSION_FAILED, errorCode(result))
        assertEquals(SessionSyncStatus.PENDING_SYNC, f.cache.store["s-1"]!!.syncStatus)
        assertTrue(f.active.current()!!.isEndPending)
        assertEquals(1_000_000L, f.active.current()!!.endRequestedAtMs)
        assertTrue(f.remote.events.none { it.startsWith("end:") })
        // Collection stopped immediately: new fixes are refused.
        assertEquals(
            ErrorCode.NO_ACTIVE_SESSION,
            errorCode(f.repository.submitLocation(fix(lat = 37.99, timestampMs = 1_010_000L))),
        )
        // Nothing is confirmed yet — the session is not marked synced.
        assertTrue(f.cache.upserted.none { it.syncStatus == SessionSyncStatus.SYNCED })

        // Back online: sync flush + end confirmation completes.
        f.remote.locationHandler = { AppResult.Success(Unit) }
        f.time.now = 1_010_000L
        assertEquals(AppResult.Success(Unit), f.repository.syncPendingNow())
        assertNull(f.active.current())
        assertEquals(SessionSyncStatus.SYNCED, f.cache.store["s-1"]!!.syncStatus)
        assertEquals(1_000_000L, f.cache.store["s-1"]!!.endedAtMs)
        assertTrue(f.pending.items.isEmpty())
    }

    @Test
    fun `end call failure keeps pending session cached as pending sync until confirmed`() = runTest {
        val f = Fixture()
        f.start()
        f.remote.endHandler = {
            f.remote.events += "end-failed"
            AppResult.Failure(AppError(ErrorCode.BACKEND_UNAVAILABLE))
        }
        val result = f.repository.endSession()
        assertEquals(ErrorCode.BACKEND_UNAVAILABLE, errorCode(result))

        val session = f.active.current()!!
        assertTrue(session.isEndPending)
        val cached = f.cache.store["s-1"]!!
        assertEquals(SessionSyncStatus.PENDING_SYNC, cached.syncStatus)
        assertEquals(1_000_000L, cached.endedAtMs)
        assertEquals(0L, cached.durationMs)
        assertTrue(f.scheduler.retry > 0)
        assertEquals(ErrorCode.BACKEND_UNAVAILABLE, f.runtime.state.value.lastError)

        // Retry confirms the pending end and updates the cached record to SYNCED.
        f.remote.endHandler = {
            f.remote.events += "end-ok"
            AppResult.Success(Unit)
        }
        assertEquals(AppResult.Success(Unit), f.repository.endPendingSessionIfNeeded())
        assertNull(f.active.current())
        assertEquals(SessionSyncStatus.SYNCED, f.cache.store["s-1"]!!.syncStatus)
        assertTrue(f.cache.upserted.any { it.syncStatus == SessionSyncStatus.PENDING_SYNC })
        assertEquals(SessionSyncStatus.SYNCED, f.cache.upserted.last().syncStatus)
        // Calling end again once cleared is a harmless success with no extra remote call.
        val callsBefore = f.remote.events.size
        assertEquals(AppResult.Success(Unit), f.repository.endPendingSessionIfNeeded())
        assertEquals(callsBefore, f.remote.events.size)
    }

    @Test
    fun `end session treats session expired or gone as already ended`() = runTest {
        listOf(
            AppError(ErrorCode.SESSION_EXPIRED),
            AppError(ErrorCode.SESSION_EXPIRED, httpStatus = 410),
        ).forEach { error ->
            val f = Fixture()
            f.start()
            f.remote.endHandler = { AppResult.Failure(error) }
            assertEquals(AppResult.Success(Unit), f.repository.endSession())
            assertNull(f.active.current())
            assertEquals(SessionSyncStatus.SYNCED, f.cache.store["s-1"]!!.syncStatus)
        }
    }

    @Test
    fun `end session non-retryable backend error is not scheduled for retry`() = runTest {
        val f = Fixture()
        f.start()
        f.remote.endHandler = { AppResult.Failure(AppError(ErrorCode.VALIDATION)) }
        assertEquals(ErrorCode.VALIDATION, errorCode(f.repository.endSession()))
        assertTrue(f.active.current()!!.isEndPending)
        assertEquals(0, f.scheduler.retry)
        assertEquals(SessionSyncStatus.PENDING_SYNC, f.cache.store["s-1"]!!.syncStatus)
    }

    // --- history ---

    @Test
    fun `history returns remote page merged with local unsynced records and caches results`() = runTest {
        val f = Fixture()
        val remoteSession = TrackingSession(
            sessionId = "remote-1",
            platform = DeliveryPlatform.WOLT,
            startedAtMs = 900_000L,
            endedAtMs = 950_000L,
            durationMs = 50_000L,
            syncStatus = SessionSyncStatus.SYNCED,
        )
        f.cache.store["local-pending"] = TrackingSession(
            sessionId = "local-pending",
            platform = DeliveryPlatform.EFOOD,
            startedAtMs = 980_000L,
            endedAtMs = 990_000L,
            syncStatus = SessionSyncStatus.PENDING_SYNC,
        )
        f.cache.store["local-old"] = TrackingSession(
            sessionId = "local-old",
            platform = DeliveryPlatform.EFOOD,
            startedAtMs = 500_000L,
            endedAtMs = 510_000L,
            syncStatus = SessionSyncStatus.LOCAL_ONLY,
        )
        f.remote.historyResult = AppResult.Success(RemoteSessionPage(listOf(remoteSession), hasMore = true, page = 1, pageSize = 20))

        val result = f.repository.getSessionHistory(page = 1, pageSize = 20)
        val page = (result as AppResult.Success).data
        assertFalse(page.fromCache)
        assertTrue(page.hasMore)
        assertEquals(listOf("local-pending", "remote-1", "local-old"), page.items.map { it.sessionId })
        assertTrue(f.cache.store.containsKey("remote-1"))

        // Page 2 does not re-prepend local pending records.
        val page2 = (f.repository.getSessionHistory(page = 2, pageSize = 20) as AppResult.Success).data
        assertEquals(listOf("remote-1"), page2.items.map { it.sessionId })
    }

    @Test
    fun `history falls back to cache with warning when backend is unavailable`() = runTest {
        val f = Fixture()
        f.cache.store["s-old"] = TrackingSession(
            sessionId = "s-old",
            platform = DeliveryPlatform.OTHER,
            startedAtMs = 100_000L,
            syncStatus = SessionSyncStatus.SYNCED,
        )
        f.remote.historyResult = AppResult.Failure(AppError(ErrorCode.NETWORK_UNAVAILABLE))

        val page = (f.repository.getSessionHistory(page = 1, pageSize = 20) as AppResult.Success).data
        assertTrue(page.fromCache)
        assertEquals(ErrorCode.NETWORK_UNAVAILABLE, page.warning)
        assertEquals(listOf("s-old"), page.items.map { it.sessionId })
        assertFalse(page.hasMore)

        // Empty remote page from cache is not fabricated.
        f.cache.store.clear()
        val failure = f.repository.getSessionHistory(page = 1, pageSize = 20)
        assertEquals(ErrorCode.NETWORK_UNAVAILABLE, errorCode(failure))
    }

    @Test
    fun `history paging over cache reports hasMore correctly`() = runTest {
        val f = Fixture()
        f.cache.store["a"] = TrackingSession("a", DeliveryPlatform.WOLT, 100_000L, syncStatus = SessionSyncStatus.SYNCED)
        f.cache.store["b"] = TrackingSession("b", DeliveryPlatform.WOLT, 200_000L, syncStatus = SessionSyncStatus.SYNCED)
        f.cache.store["c"] = TrackingSession("c", DeliveryPlatform.WOLT, 300_000L, syncStatus = SessionSyncStatus.SYNCED)
        f.remote.historyResult = AppResult.Failure(AppError(ErrorCode.SERVER_ERROR))

        val first = (f.repository.getSessionHistory(page = 1, pageSize = 2) as AppResult.Success).data
        assertEquals(2, first.items.size)
        assertTrue(first.hasMore)
        val second = (f.repository.getSessionHistory(page = 2, pageSize = 2) as AppResult.Success).data
        assertEquals(1, second.items.size)
        assertFalse(second.hasMore)
        assertTrue(first.items.map { it.sessionId }.intersect(second.items.map { it.sessionId }.toSet()).isEmpty())
    }
}
