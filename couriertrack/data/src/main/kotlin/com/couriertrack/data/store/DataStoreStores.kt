package com.couriertrack.data.store

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.doublePreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStoreFile
import com.couriertrack.domain.device.DeviceIdProvider
import com.couriertrack.domain.model.ActiveSession
import com.couriertrack.domain.model.DeliveryPlatform
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.IOException
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

@Singleton
class DataStoreActiveSessionStore @Inject constructor(
    @ApplicationContext context: Context,
) : ActiveSessionStore {

    private val dataStore: DataStore<Preferences> = PreferenceDataStoreFactory.create(
        produceFile = { context.preferencesDataStoreFile("couriertrack_session") },
    )

    private val safeData = dataStore.data.catch { error ->
        if (error is IOException) emit(emptyPreferences()) else throw error
    }

    override val activeSession: Flow<ActiveSession?> = safeData
        .map { it.toActiveSession() }
        .distinctUntilChanged()

    override val lastSyncedAtMs: Flow<Long?> = safeData
        .map { it[KEY_LAST_SYNCED_AT] }
        .distinctUntilChanged()

    override suspend fun current(): ActiveSession? = activeSession.first()

    override suspend fun start(session: ActiveSession) {
        dataStore.edit { prefs ->
            prefs.writeSession(session)
        }
    }

    override suspend fun markEndRequested(requestedAtMs: Long): ActiveSession? {
        var updated: ActiveSession? = null
        dataStore.edit { prefs ->
            val current = prefs.toActiveSession()
            if (current == null) {
                updated = null
            } else {
                val next = current.copy(endRequestedAtMs = current.endRequestedAtMs ?: requestedAtMs)
                prefs.writeSession(next)
                updated = next
            }
        }
        return updated
    }

    override suspend fun recordAcceptedLocation(
        latitude: Double,
        longitude: Double,
        atMs: Long,
        distanceDeltaMeters: Double,
    ): ActiveSession? {
        var updated: ActiveSession? = null
        dataStore.edit { prefs ->
            val current = prefs.toActiveSession()
            if (current == null) {
                updated = null
            } else {
                val next = current.copy(
                    distanceMeters = current.distanceMeters + distanceDeltaMeters.coerceAtLeast(0.0),
                    lastQueuedLatitude = latitude,
                    lastQueuedLongitude = longitude,
                    lastQueuedAtMs = atMs,
                )
                prefs.writeSession(next)
                updated = next
            }
        }
        return updated
    }

    override suspend fun clear() {
        dataStore.edit { prefs -> prefs.removeSessionKeys() }
    }

    override suspend fun clearAll() {
        dataStore.edit { it.clear() }
    }

    override suspend fun setLastSyncedAt(atMs: Long) {
        dataStore.edit { prefs -> prefs[KEY_LAST_SYNCED_AT] = atMs }
    }

    private fun Preferences.toActiveSession(): ActiveSession? {
        val id = this[KEY_SESSION_ID]?.takeIf { it.isNotBlank() } ?: return null
        val platform = DeliveryPlatform.fromApiValue(this[KEY_PLATFORM]) ?: DeliveryPlatform.OTHER
        val startedAt = this[KEY_STARTED_AT] ?: return null
        val courierId = this[KEY_COURIER_ID] ?: return null
        return ActiveSession(
            sessionId = id,
            platform = platform,
            courierId = courierId,
            startedAtMs = startedAt,
            endRequestedAtMs = this[KEY_END_REQUESTED_AT],
            distanceMeters = this[KEY_DISTANCE_METERS] ?: 0.0,
            lastQueuedLatitude = this[KEY_LAST_LAT],
            lastQueuedLongitude = this[KEY_LAST_LNG],
            lastQueuedAtMs = this[KEY_LAST_QUEUED_AT],
        )
    }

    private fun androidx.datastore.preferences.core.MutablePreferences.writeSession(session: ActiveSession) {
        this[KEY_SESSION_ID] = session.sessionId
        this[KEY_PLATFORM] = session.platform.apiValue
        this[KEY_COURIER_ID] = session.courierId
        this[KEY_STARTED_AT] = session.startedAtMs
        val endRequestedAt = session.endRequestedAtMs
        if (endRequestedAt != null) this[KEY_END_REQUESTED_AT] = endRequestedAt else remove(KEY_END_REQUESTED_AT)
        this[KEY_DISTANCE_METERS] = session.distanceMeters
        val lastLat = session.lastQueuedLatitude
        if (lastLat != null) this[KEY_LAST_LAT] = lastLat else remove(KEY_LAST_LAT)
        val lastLng = session.lastQueuedLongitude
        if (lastLng != null) this[KEY_LAST_LNG] = lastLng else remove(KEY_LAST_LNG)
        val lastQueuedAt = session.lastQueuedAtMs
        if (lastQueuedAt != null) this[KEY_LAST_QUEUED_AT] = lastQueuedAt else remove(KEY_LAST_QUEUED_AT)
    }

    private fun androidx.datastore.preferences.core.MutablePreferences.removeSessionKeys() {
        remove(KEY_SESSION_ID)
        remove(KEY_PLATFORM)
        remove(KEY_COURIER_ID)
        remove(KEY_STARTED_AT)
        remove(KEY_END_REQUESTED_AT)
        remove(KEY_DISTANCE_METERS)
        remove(KEY_LAST_LAT)
        remove(KEY_LAST_LNG)
        remove(KEY_LAST_QUEUED_AT)
    }

    private companion object {
        val KEY_SESSION_ID = stringPreferencesKey("active_session_id")
        val KEY_PLATFORM = stringPreferencesKey("active_platform")
        val KEY_COURIER_ID = stringPreferencesKey("active_courier_id")
        val KEY_STARTED_AT = longPreferencesKey("active_started_at")
        val KEY_END_REQUESTED_AT = longPreferencesKey("active_end_requested_at")
        val KEY_DISTANCE_METERS = doublePreferencesKey("active_distance_meters")
        val KEY_LAST_LAT = doublePreferencesKey("active_last_lat")
        val KEY_LAST_LNG = doublePreferencesKey("active_last_lng")
        val KEY_LAST_QUEUED_AT = longPreferencesKey("active_last_queued_at")
        val KEY_LAST_SYNCED_AT = longPreferencesKey("last_synced_at")
    }
}

@Singleton
class DataStoreDeviceIdProvider @Inject constructor(
    @ApplicationContext context: Context,
) : DeviceIdProvider {

    private val dataStore: DataStore<Preferences> = PreferenceDataStoreFactory.create(
        produceFile = { context.preferencesDataStoreFile("couriertrack_device") },
    )

    override suspend fun deviceId(): String {
        val existing = dataStore.data.first()[KEY_DEVICE_ID]
        if (!existing.isNullOrBlank()) return existing
        val generated = UUID.randomUUID().toString()
        dataStore.edit { prefs ->
            if (prefs[KEY_DEVICE_ID].isNullOrBlank()) prefs[KEY_DEVICE_ID] = generated
        }
        return dataStore.data.first()[KEY_DEVICE_ID] ?: generated
    }

    private companion object {
        val KEY_DEVICE_ID = stringPreferencesKey("device_id")
    }
}
