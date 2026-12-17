package com.couriertrack.authentication.storage

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStoreFile
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import com.couriertrack.domain.model.CourierProfile
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

/** Non-sensitive courier profile cache used for dashboard display. */
@Singleton
class AuthLocalStore @Inject constructor(
    @ApplicationContext context: Context,
) {
    private val dataStore: DataStore<Preferences> = PreferenceDataStoreFactory.create(
        produceFile = { context.preferencesDataStoreFile("couriertrack_auth") },
    )

    val profile: Flow<CourierProfile?> = dataStore.data.map { prefs -> prefs.toProfile() }

    suspend fun currentProfile(): CourierProfile? = profile.first()

    suspend fun saveProfile(profile: CourierProfile) {
        dataStore.edit { prefs ->
            prefs[KEY_LOGGED_IN] = true
            prefs[KEY_ID] = profile.id
            prefs[KEY_NAME] = profile.name
            profile.email?.let { prefs[KEY_EMAIL] = it } ?: prefs.remove(KEY_EMAIL)
            profile.phone?.let { prefs[KEY_PHONE] = it } ?: prefs.remove(KEY_PHONE)
            profile.vehicle?.let { prefs[KEY_VEHICLE] = it } ?: prefs.remove(KEY_VEHICLE)
            profile.appId?.takeIf { it.isNotBlank() }?.let { prefs[KEY_APP_ID] = it } ?: prefs.remove(KEY_APP_ID)
        }
    }

    suspend fun clear() {
        dataStore.edit { it.clear() }
    }

    private fun Preferences.toProfile(): CourierProfile? {
        if (this[KEY_LOGGED_IN] != true) return null
        val id = this[KEY_ID]?.takeIf { it.isNotBlank() } ?: return null
        val name = this[KEY_NAME]?.takeIf { it.isNotBlank() } ?: id
        return CourierProfile(
            id = id,
            name = name,
            email = this[KEY_EMAIL],
            phone = this[KEY_PHONE],
            vehicle = this[KEY_VEHICLE],
            appId = this[KEY_APP_ID],
        )
    }

    private companion object {
        val KEY_LOGGED_IN = booleanPreferencesKey("logged_in")
        val KEY_ID = stringPreferencesKey("courier_id")
        val KEY_NAME = stringPreferencesKey("courier_name")
        val KEY_EMAIL = stringPreferencesKey("courier_email")
        val KEY_PHONE = stringPreferencesKey("courier_phone")
        val KEY_VEHICLE = stringPreferencesKey("courier_vehicle")
        val KEY_APP_ID = stringPreferencesKey("courier_app_id")
    }
}
