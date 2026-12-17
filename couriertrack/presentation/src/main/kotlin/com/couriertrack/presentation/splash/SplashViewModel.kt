package com.couriertrack.presentation.splash

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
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
) : ViewModel() {

    private val _destination = MutableStateFlow<SplashDestination?>(null)
    val destination: StateFlow<SplashDestination?> = _destination.asStateFlow()

    init {
        viewModelScope.launch {
            val resolved = withContext(Dispatchers.IO) {
                if (!authRepository.isAuthenticated()) {
                    SplashDestination.Login
                } else {
                    authRepository.refreshSessionIfNeeded()
                    if (authRepository.isAuthenticated()) SplashDestination.Dashboard else SplashDestination.Login
                }
            }
            _destination.value = resolved
        }
    }
}
