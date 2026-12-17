package com.couriertrack.presentation.settings

import android.content.Context
import android.os.Build
import android.os.PowerManager
import androidx.annotation.StringRes
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.couriertrack.domain.model.AppLanguage
import com.couriertrack.domain.model.AppSettings
import com.couriertrack.domain.model.AutoTrackingStatus
import com.couriertrack.domain.model.CourierProfile
import com.couriertrack.domain.model.ThemeMode
import com.couriertrack.domain.repository.AuthRepository
import com.couriertrack.domain.repository.AutoTrackingController
import com.couriertrack.domain.repository.SettingsRepository
import com.couriertrack.domain.repository.TrackingRepository
import com.couriertrack.network.DebugBaseUrlStore
import com.couriertrack.presentation.R
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class SettingsUiState(
    val settings: AppSettings = AppSettings(),
    val profile: CourierProfile? = null,
    val hasActiveSession: Boolean = false,
    val appVersion: String = "1.0.0",
    val batteryOptimizationIgnored: Boolean = false,
    val loggingOut: Boolean = false,
    /** True for App-ID linked profiles (automatic work-triggered tracking). */
    val autoMode: Boolean = false,
    val autoStatus: AutoTrackingStatus = AutoTrackingStatus(),
    /** Debug builds only: shows the Connection (debug) card. */
    val isDebugBuild: Boolean = false,
    /** Base URL compiled into this build. */
    val defaultBaseUrl: String = "",
    /** Runtime override stored on this device (null = using the build default). */
    val baseUrlOverride: String? = null,
)

sealed interface SettingsEvent {
    data object LoggedOut : SettingsEvent
    data class ShowMessage(@StringRes val messageRes: Int) : SettingsEvent
}

@HiltViewModel
class SettingsViewModel @Inject constructor(
    @ApplicationContext private val appContext: Context,
    private val settingsRepository: SettingsRepository,
    private val authRepository: AuthRepository,
    private val trackingRepository: TrackingRepository,
    private val debugBaseUrlStore: DebugBaseUrlStore,
    private val autoTrackingController: AutoTrackingController,
) : ViewModel() {

    private val batteryOptimizationIgnored = MutableStateFlow(checkBatteryOptimizationIgnored())
    private val loggingOut = MutableStateFlow(false)

    private val _events = Channel<SettingsEvent>(Channel.BUFFERED)
    val events: Flow<SettingsEvent> = _events.receiveAsFlow()

    private val appVersion: String = runCatching {
        appContext.packageManager.getPackageInfo(appContext.packageName, 0).versionName
    }.getOrNull() ?: "1.0.0"

    private data class Flags(
        val batteryIgnored: Boolean,
        val loggingOut: Boolean,
        val baseUrlOverride: String?,
    )

    private val defaultBaseUrl: String = runCatching { debugBaseUrlStore.defaultBaseUrl }
        .getOrDefault("")
    private val isDebugBuild: Boolean = debugBaseUrlStore.isDebugBuild

    val uiState: StateFlow<SettingsUiState> = combine(
        settingsRepository.settings,
        authRepository.observeProfile(),
        trackingRepository.observeSnapshot(),
        combine(
            batteryOptimizationIgnored,
            loggingOut,
            debugBaseUrlStore.overrideUrl,
        ) { ignored, out, overrideUrl -> Flags(ignored, out, overrideUrl) },
        autoTrackingController.status,
    ) { settings, profile, snapshot, flags, autoStatus ->
        SettingsUiState(
            settings = settings,
            profile = profile,
            hasActiveSession = snapshot.session != null,
            appVersion = appVersion,
            batteryOptimizationIgnored = flags.batteryIgnored,
            loggingOut = flags.loggingOut,
            autoMode = profile?.isAutoModeEligible == true,
            autoStatus = autoStatus,
            isDebugBuild = isDebugBuild,
            defaultBaseUrl = defaultBaseUrl,
            baseUrlOverride = flags.baseUrlOverride,
        )
    }.stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5_000),
        SettingsUiState(
            appVersion = appVersion,
            isDebugBuild = isDebugBuild,
            defaultBaseUrl = defaultBaseUrl,
            batteryOptimizationIgnored = batteryOptimizationIgnored.value,
        ),
    )

    fun refreshBatteryOptimizationState() {
        batteryOptimizationIgnored.value = checkBatteryOptimizationIgnored()
    }

    fun setLanguage(language: AppLanguage) {
        viewModelScope.launch { settingsRepository.setLanguage(language) }
    }

    fun setTheme(theme: ThemeMode) {
        viewModelScope.launch { settingsRepository.setTheme(theme) }
    }

    fun decreaseInterval() {
        viewModelScope.launch {
            val current = settingsRepository.current().intervalSeconds
            if (current - INTERVAL_STEP >= MIN_INTERVAL) settingsRepository.setIntervalSeconds(current - INTERVAL_STEP)
        }
    }

    fun increaseInterval() {
        viewModelScope.launch {
            val current = settingsRepository.current().intervalSeconds
            if (current + INTERVAL_STEP <= MAX_INTERVAL) settingsRepository.setIntervalSeconds(current + INTERVAL_STEP)
        }
    }

    fun decreaseAccuracyThreshold() {
        viewModelScope.launch {
            val current = settingsRepository.current().minAccuracyMeters
            if (current - ACCURACY_STEP >= MIN_ACCURACY) settingsRepository.setMinAccuracyMeters(current - ACCURACY_STEP)
        }
    }

    fun increaseAccuracyThreshold() {
        viewModelScope.launch {
            val current = settingsRepository.current().minAccuracyMeters
            if (current + ACCURACY_STEP <= MAX_ACCURACY) settingsRepository.setMinAccuracyMeters(current + ACCURACY_STEP)
        }
    }

    /** Enables/disables automatic work-triggered tracking and arms/disarms the standby service. */
    fun setAutoTrackingEnabled(enabled: Boolean) {
        viewModelScope.launch {
            settingsRepository.setAutoTrackingEnabled(enabled)
            if (!enabled) {
                autoTrackingController.stopStandby()
            } else if (uiState.value.profile?.isAutoModeEligible == true) {
                autoTrackingController.startStandby()
            }
        }
    }

    fun logout() {
        if (loggingOut.value) return
        val state = uiState.value
        // Manual profiles must end their session explicitly; App-ID profiles end it here
        // automatically (end confirmed with the backend before the token is cleared).
        if (state.hasActiveSession && !state.autoMode) {
            viewModelScope.launch {
                _events.send(SettingsEvent.ShowMessage(R.string.settings_end_session_before_logout))
            }
            return
        }
        loggingOut.value = true
        viewModelScope.launch {
            try {
                if (state.autoMode) {
                    autoTrackingController.stopStandby()
                    if (state.hasActiveSession) {
                        runCatching { trackingRepository.endSession() }
                    }
                }
                authRepository.logout()
                _events.send(SettingsEvent.LoggedOut)
            } finally {
                loggingOut.value = false
            }
        }
    }

    /** Debug builds only: validate, persist and immediately apply a local backend base URL. */
    fun saveDebugBaseUrl(raw: String) {
        val saved = debugBaseUrlStore.setOverride(raw)
        viewModelScope.launch {
            _events.send(
                if (saved != null) {
                    SettingsEvent.ShowMessage(R.string.settings_api_base_url_saved)
                } else {
                    SettingsEvent.ShowMessage(R.string.settings_api_base_url_invalid)
                },
            )
        }
    }

    /** Debug builds only: remove the runtime override and fall back to the build default. */
    fun resetDebugBaseUrl() {
        debugBaseUrlStore.clear()
        viewModelScope.launch {
            _events.send(SettingsEvent.ShowMessage(R.string.settings_api_base_url_reset))
        }
    }

    private fun checkBatteryOptimizationIgnored(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        val powerManager = appContext.getSystemService(PowerManager::class.java)
        return runCatching { powerManager?.isIgnoringBatteryOptimizations(appContext.packageName) == true }
            .getOrDefault(false)
    }

    private companion object {
        const val INTERVAL_STEP = 5
        const val MIN_INTERVAL = 5
        const val MAX_INTERVAL = 60
        const val ACCURACY_STEP = 10
        const val MIN_ACCURACY = 10
        const val MAX_ACCURACY = 500
    }
}
