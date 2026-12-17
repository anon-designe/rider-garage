package com.couriertrack.core.preferences

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStoreFile
import com.couriertrack.common.validation.InputValidator
import com.couriertrack.common.validation.ValidationResult
import com.couriertrack.domain.model.AppLanguage
import com.couriertrack.domain.model.AppSettings
import com.couriertrack.domain.model.ThemeMode
import com.couriertrack.domain.repository.SettingsRepository
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

@Singleton
class AppPreferencesRepository @Inject constructor(
    @ApplicationContext context: Context,
) : SettingsRepository {

    private val dataStore: DataStore<Preferences> = PreferenceDataStoreFactory.create(
        produceFile = { context.preferencesDataStoreFile("couriertrack_settings") },
    )

    override val settings: Flow<AppSettings> = dataStore.data
        .catch { error -> if (error is IOException) emit(emptyPreferences()) else throw error }
        .map { it.toSettings() }

    override suspend fun current(): AppSettings = settings.first()

    override suspend fun setLanguage(language: AppLanguage) {
        dataStore.edit { it[KEY_LANGUAGE] = language.name }
    }

    override suspend fun setTheme(theme: ThemeMode) {
        dataStore.edit { it[KEY_THEME] = theme.name }
    }

    override suspend fun setIntervalSeconds(seconds: Int): Boolean {
        if (InputValidator.validateIntervalSeconds(seconds) !is ValidationResult.Valid) return false
        dataStore.edit { it[KEY_INTERVAL] = seconds }
        return true
    }

    override suspend fun setMinAccuracyMeters(meters: Int): Boolean {
        if (InputValidator.validateAccuracyThreshold(meters) !is ValidationResult.Valid) return false
        dataStore.edit { it[KEY_ACCURACY] = meters }
        return true
    }

    override suspend fun setAutoTrackingEnabled(enabled: Boolean) {
        dataStore.edit { it[KEY_AUTO_TRACKING] = enabled }
    }

    private fun Preferences.toSettings(): AppSettings = AppSettings(
        language = enumOrDefault(this[KEY_LANGUAGE], AppLanguage.SYSTEM),
        theme = enumOrDefault(this[KEY_THEME], ThemeMode.SYSTEM),
        intervalSeconds = (this[KEY_INTERVAL] ?: DEFAULT_INTERVAL).coerceIn(MIN_INTERVAL, MAX_INTERVAL),
        minAccuracyMeters = (this[KEY_ACCURACY] ?: DEFAULT_ACCURACY).coerceIn(MIN_ACCURACY, MAX_ACCURACY),
        autoTrackingEnabled = this[KEY_AUTO_TRACKING] ?: true,
    )

    private inline fun <reified T : Enum<T>> enumOrDefault(raw: String?, default: T): T =
        raw?.let { name -> enumValues<T>().firstOrNull { it.name == name } } ?: default

    private companion object {
        val KEY_LANGUAGE = stringPreferencesKey("language")
        val KEY_THEME = stringPreferencesKey("theme")
        val KEY_INTERVAL = intPreferencesKey("interval_seconds")
        val KEY_ACCURACY = intPreferencesKey("min_accuracy_meters")
        val KEY_AUTO_TRACKING = booleanPreferencesKey("auto_tracking_enabled")
        const val DEFAULT_INTERVAL = 5
        const val MIN_INTERVAL = 5
        const val MAX_INTERVAL = 60
        const val DEFAULT_ACCURACY = 100
        const val MIN_ACCURACY = 10
        const val MAX_ACCURACY = 500
    }
}
