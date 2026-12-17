package com.couriertrack.presentation.splash

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.couriertrack.common.result.AppResult
import com.couriertrack.domain.device.DeviceIdProvider
import com.couriertrack.domain.repository.AuthRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

sealed interface SplashDestination {
    data object Login : SplashDestination
    data object Dashboard : SplashDestination
}

@HiltViewModel
class SplashViewModel @Inject constructor(
    private val authRepository: AuthRepository,
    private val deviceIdProvider: DeviceIdProvider,
) : ViewModel() {

    private val _destination = MutableStateFlow<SplashDestination?>(null)
    val destination: StateFlow<SplashDestination?> = _destination.asStateFlow()

    init {
        resolveDestination()
    }

    /**
     * Zero-touch startup: when this device has no session yet it links itself automatically
     * with its stable device id (no App ID, email or password). The login screen is only a
     * fallback for when the backend cannot be reached.
     */
    private fun resolveDestination() {
        viewModelScope.launch {
            val resolved = withContext(Dispatchers.IO) {
                if (!authRepository.isAuthenticated()) {
                    autoLinkOrLogin()
                } else {
                    authRepository.refreshSessionIfNeeded()
                    if (authRepository.isAuthenticated()) {
                        SplashDestination.Dashboard
                    } else {
                        // Stored session is unusable: try a silent zero-touch relink first.
                        autoLinkOrLogin()
                    }
                }
            }
            _destination.value = resolved
        }
    }

    private suspend fun autoLinkOrLogin(): SplashDestination {
        val deviceId = runCatching { deviceIdProvider.deviceId() }.getOrNull()
        if (deviceId.isNullOrBlank()) return SplashDestination.Login
        return when (authRepository.autoLink(deviceId)) {
            is AppResult.Success -> SplashDestination.Dashboard
            is AppResult.Failure -> SplashDestination.Login
        }
    }
}