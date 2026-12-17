package com.couriertrack.presentation.login

import androidx.annotation.StringRes
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.couriertrack.common.result.AppResult
import com.couriertrack.common.validation.InputValidator
import com.couriertrack.common.validation.ValidationResult
import com.couriertrack.domain.repository.AuthRepository
import com.couriertrack.network.DebugBaseUrlStore
import com.couriertrack.presentation.util.messageRes
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class LoginMode {
    /** Primary flow: link with the Wolt/eFood App ID from the Rider Garage driver profile. */
    APP_ID,

    /** Optional fallback for courier accounts that still use email/phone + password. */
    PASSWORD,
}

data class LoginUiState(
    val mode: LoginMode = LoginMode.APP_ID,
    val appId: String = "",
    val identifier: String = "",
    val password: String = "",
    val rememberMe: Boolean = true,
    val passwordVisible: Boolean = false,
    val loading: Boolean = false,
    @StringRes val errorRes: Int? = null,
    val showForgotPasswordDialog: Boolean = false,
    val authenticated: Boolean = false,
    /** Debug builds only: lets the user point at a local/LAN backend before logging in. */
    val isDebugBuild: Boolean = false,
    val activeBaseUrl: String = "",
    val showServerDialog: Boolean = false,
    val serverInput: String = "",
    val serverError: Boolean = false,
)

@HiltViewModel
class LoginViewModel @Inject constructor(
    private val authRepository: AuthRepository,
    private val debugBaseUrlStore: DebugBaseUrlStore,
) : ViewModel() {

    private val defaultBaseUrl: String = runCatching { debugBaseUrlStore.defaultBaseUrl }.getOrDefault("")
    private val isDebugBuild: Boolean = debugBaseUrlStore.isDebugBuild

    private val _uiState = MutableStateFlow(
        LoginUiState(
            isDebugBuild = isDebugBuild,
            activeBaseUrl = debugBaseUrlStore.overrideUrl.value ?: defaultBaseUrl,
        ),
    )
    val uiState: StateFlow<LoginUiState> = _uiState.asStateFlow()

    init {
        if (isDebugBuild) {
            viewModelScope.launch {
                debugBaseUrlStore.overrideUrl.collect { override ->
                    _uiState.update { it.copy(activeBaseUrl = override ?: defaultBaseUrl) }
                }
            }
        }
    }

    fun onAppIdChange(value: String) {
        _uiState.update { it.copy(appId = value.take(MAX_APP_ID_INPUT), errorRes = null) }
    }

    fun onIdentifierChange(value: String) {
        _uiState.update { it.copy(identifier = value, errorRes = null) }
    }

    fun onPasswordChange(value: String) {
        _uiState.update { it.copy(password = value, errorRes = null) }
    }

    fun onRememberMeChange(value: Boolean) {
        _uiState.update { it.copy(rememberMe = value) }
    }

    fun togglePasswordVisibility() {
        _uiState.update { it.copy(passwordVisible = !it.passwordVisible) }
    }

    fun toggleMode() {
        _uiState.update {
            it.copy(
                mode = if (it.mode == LoginMode.APP_ID) LoginMode.PASSWORD else LoginMode.APP_ID,
                errorRes = null,
                passwordVisible = false,
            )
        }
    }

    fun onForgotPasswordClick() {
        _uiState.update { it.copy(showForgotPasswordDialog = true) }
    }

    fun dismissForgotPasswordDialog() {
        _uiState.update { it.copy(showForgotPasswordDialog = false) }
    }

    /** Debug builds only: open the local backend URL dialog from the login screen. */
    fun onOpenServerDialog() {
        val current = _uiState.value
        if (!current.isDebugBuild) return
        _uiState.update {
            it.copy(
                showServerDialog = true,
                serverInput = current.activeBaseUrl,
                serverError = false,
            )
        }
    }

    fun onDismissServerDialog() {
        _uiState.update { it.copy(showServerDialog = false, serverError = false) }
    }

    fun onServerInputChange(value: String) {
        _uiState.update { it.copy(serverInput = value, serverError = false) }
    }

    fun onSaveServer() {
        val saved = debugBaseUrlStore.setOverride(_uiState.value.serverInput)
        if (saved == null) {
            _uiState.update { it.copy(serverError = true) }
            return
        }
        _uiState.update {
            it.copy(
                showServerDialog = false,
                serverError = false,
                activeBaseUrl = saved,
                errorRes = null,
            )
        }
    }

    fun onResetServer() {
        debugBaseUrlStore.clear()
        _uiState.update {
            it.copy(
                showServerDialog = false,
                serverError = false,
                activeBaseUrl = defaultBaseUrl,
                serverInput = defaultBaseUrl,
                errorRes = null,
            )
        }
    }

    /** Primary flow: link this device with the driver's Wolt/eFood App ID (no password). */
    fun submitAppId() {
        val current = _uiState.value
        if (current.loading) return
        val validation = InputValidator.validateAppId(current.appId)
        if (validation is ValidationResult.Invalid) {
            _uiState.update { it.copy(errorRes = validation.reason.messageRes()) }
            return
        }
        _uiState.update { it.copy(loading = true, errorRes = null) }
        viewModelScope.launch {
            when (val result = authRepository.pairWithAppId(current.appId)) {
                is AppResult.Success -> _uiState.update { it.copy(loading = false, authenticated = true, errorRes = null) }
                is AppResult.Failure -> _uiState.update {
                    it.copy(loading = false, errorRes = result.error.code.messageRes())
                }
            }
        }
    }

    /** Fallback flow: classic email/phone + password sign-in. */
    fun submit() {
        val current = _uiState.value
        if (current.loading) return
        val identifierValidation = InputValidator.validateIdentifier(current.identifier)
        if (identifierValidation is ValidationResult.Invalid) {
            _uiState.update { it.copy(errorRes = identifierValidation.reason.messageRes()) }
            return
        }
        val passwordValidation = InputValidator.validatePassword(current.password)
        if (passwordValidation is ValidationResult.Invalid) {
            _uiState.update { it.copy(errorRes = passwordValidation.reason.messageRes()) }
            return
        }
        _uiState.update { it.copy(loading = true, errorRes = null) }
        viewModelScope.launch {
            when (val result = authRepository.login(current.identifier, current.password, current.rememberMe)) {
                is AppResult.Success -> _uiState.update { it.copy(loading = false, authenticated = true, errorRes = null) }
                is AppResult.Failure -> _uiState.update {
                    it.copy(loading = false, errorRes = result.error.code.messageRes())
                }
            }
        }
    }

    private companion object {
        const val MAX_APP_ID_INPUT = 40
    }
}
