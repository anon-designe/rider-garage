package com.couriertrack.data.repository

import com.couriertrack.data.store.ActiveSessionStore
import com.couriertrack.data.store.PendingLocationStore
import com.couriertrack.data.store.SessionCache
import com.couriertrack.domain.repository.TrackingRuntimeStateStore
import com.couriertrack.domain.repository.UserDataCleaner
import javax.inject.Inject
import javax.inject.Singleton

/** Wipes all device-local tracking data on logout (queue, cache, active session state). */
@Singleton
class TrackingLocalDataCleaner @Inject constructor(
    private val pendingStore: PendingLocationStore,
    private val activeSessionStore: ActiveSessionStore,
    private val sessionCache: SessionCache,
    private val runtimeState: TrackingRuntimeStateStore,
) : UserDataCleaner {
    override suspend fun clearLocalUserData() {
        pendingStore.clear()
        activeSessionStore.clearAll()
        sessionCache.clear()
        runtimeState.reset()
    }
}
