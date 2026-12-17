package com.couriertrack.presentation

import androidx.appcompat.app.AppCompatDelegate
import androidx.core.os.LocaleListCompat
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.couriertrack.domain.model.AppLanguage
import com.couriertrack.domain.model.AppSettings
import com.couriertrack.domain.repository.AuthRepository
import com.couriertrack.domain.repository.AutoTrackingController
import com.couriertrack.domain.repository.SettingsRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

@HiltViewModel
class MainViewModel @Inject constructor(
    settingsRepository: SettingsRepository,
    authRepository: AuthRepository,
    private val autoTrackingController: AutoTrackingController,
) : ViewModel() {

    val settings: StateFlow<AppSettings> = settingsRepository.settings
        .stateIn(viewModelScope, SharingStarted.Eagerly, AppSettings())

    val sessionExpiredEvents: Flow<Unit> = authRepository.sessionExpiredEvents

    init {
        viewModelScope.launch {
            settingsRepository.settings
                .map { it.language }
                .distinctUntilChanged()
                .collect { applyLanguage(it) }
        }
        // Whenever the app is visible, arm the standby service for App-ID linked profiles
        // whose auto-tracking is enabled; disarm it otherwise (logout, auto off, manual login).
        viewModelScope.launch {
            combine(authRepository.observeProfile(), settingsRepository.settings) { profile, settings ->
                profile != null && profile.isAutoModeEligible && settings.autoTrackingEnabled
            }
                .distinctUntilChanged()
                .collect { armed ->
                    if (armed) {
                        if (!autoTrackingController.status.value.serviceRunning) {
                            autoTrackingController.startStandby()
                        }
                    } else {
                        autoTrackingController.stopStandby()
                    }
                }
        }
    }

    private fun applyLanguage(language: AppLanguage) {
        val desiredTag = language.tag.orEmpty()
        val current = AppCompatDelegate.getApplicationLocales().toLanguageTags()
        if (desiredTag.isEmpty()) {
            if (current.isNotEmpty()) {
                AppCompatDelegate.setApplicationLocales(LocaleListCompat.getEmptyLocaleList())
            }
        } else if (current != desiredTag) {
            AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags(desiredTag))
        }
    }
}
