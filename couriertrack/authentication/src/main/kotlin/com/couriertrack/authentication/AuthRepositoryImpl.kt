package com.couriertrack.authentication

import com.couriertrack.authentication.storage.AuthLocalStore
import com.couriertrack.authentication.storage.SecureTokenStore
import com.couriertrack.common.auth.JwtUtils
import com.couriertrack.common.result.AppError
import com.couriertrack.common.result.AppResult
import com.couriertrack.common.result.ErrorCode
import com.couriertrack.common.time.TimeProvider
import com.couriertrack.common.validation.InputValidator
import com.couriertrack.common.validation.ValidationResult
import com.couriertrack.domain.model.CourierProfile
import com.couriertrack.domain.repository.AuthRepository
import com.couriertrack.domain.repository.UserDataCleaner
import com.couriertrack.network.ApiOperation
import com.couriertrack.network.ApiParsers
import com.couriertrack.network.api.CourierTrackApi
import com.couriertrack.network.dto.AutoLinkRequestDto
import com.couriertrack.network.dto.LoginRequestDto
import com.couriertrack.network.dto.PairRequestDto
import com.couriertrack.network.safeApiCall
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.Flow

@Singleton
class AuthRepositoryImpl @Inject constructor(
    private val api: CourierTrackApi,
    private val tokenStore: SecureTokenStore,
    private val localStore: AuthLocalStore,
    private val tokenRefresher: AuthTokenRefresher,
    private val eventBus: AuthSessionEventBus,
    private val userDataCleaner: UserDataCleaner,
    private val timeProvider: TimeProvider,
) : AuthRepository {

    override suspend fun isAuthenticated(): Boolean {
        if (!tokenStore.hasAnySession()) return false
        if (!tokenStore.isAccessTokenExpired(timeProvider.now())) return !tokenStore.accessToken().isNullOrBlank()
        return tokenStore.hasRefreshToken()
    }

    override suspend fun refreshSessionIfNeeded(): Boolean {
        val token = tokenStore.accessToken()
        if (!token.isNullOrBlank() && !tokenStore.isAccessTokenExpired(timeProvider.now())) return true
        if (!tokenStore.hasRefreshToken()) return false
        return tokenRefresher.refresh()
    }

    override suspend fun login(identifier: String, password: String, rememberMe: Boolean): AppResult<CourierProfile> {
        if (InputValidator.validateIdentifier(identifier) !is ValidationResult.Valid) {
            return failure(ErrorCode.VALIDATION, "INVALID_IDENTIFIER")
        }
        if (InputValidator.validatePassword(password) !is ValidationResult.Valid) {
            return failure(ErrorCode.VALIDATION, "INVALID_PASSWORD")
        }
        val trimmed = identifier.trim()
        val isEmail = trimmed.contains("@")
        val request = LoginRequestDto(
            email = if (isEmail) trimmed else null,
            phone = if (isEmail) null else trimmed,
            password = password,
        )
        return when (val response = safeApiCall(ApiOperation.LOGIN) { api.login(request) }) {
            is AppResult.Failure -> response
            is AppResult.Success -> {
                when (val parsed = ApiParsers.parseLogin(response.data, ApiOperation.LOGIN)) {
                    is AppResult.Failure -> parsed
                    is AppResult.Success -> {
                        val payload = parsed.data
                        val courierId = payload.courierId?.takeIf { it.isNotBlank() }
                            ?: JwtUtils.subject(payload.accessToken)
                            ?: trimmed
                        val profile = CourierProfile(
                            id = courierId,
                            name = payload.name?.takeIf { it.isNotBlank() } ?: courierId,
                            email = payload.email ?: if (isEmail) trimmed else null,
                            phone = payload.phone ?: if (!isEmail) trimmed else null,
                            vehicle = payload.vehicle,
                            appId = payload.appId,
                        )
                        val expiresAt = resolveExpiryMs(
                            payload.expiresInSeconds,
                            payload.expiresAtIso,
                            timeProvider.now(),
                        )
                        tokenStore.saveTokens(
                            accessToken = payload.accessToken,
                            refreshToken = payload.refreshToken,
                            expiresAtMs = expiresAt,
                            rememberMe = rememberMe,
                        )
                        localStore.saveProfile(profile)
                        AppResult.Success(profile)
                    }
                }
            }
        }
    }

    override suspend fun pairWithAppId(appId: String): AppResult<CourierProfile> {
        if (InputValidator.validateAppId(appId) !is ValidationResult.Valid) {
            return failure(ErrorCode.VALIDATION, "INVALID_APP_ID")
        }
        val trimmed = appId.trim()
        val request = PairRequestDto(appId = trimmed)
        return when (val response = safeApiCall(ApiOperation.PAIR) { api.pair(request) }) {
            is AppResult.Failure -> response
            is AppResult.Success -> {
                when (val parsed = ApiParsers.parseLogin(response.data, ApiOperation.PAIR)) {
                    is AppResult.Failure -> parsed
                    is AppResult.Success -> {
                        val payload = parsed.data
                        val courierId = payload.courierId?.takeIf { it.isNotBlank() }
                            ?: JwtUtils.subject(payload.accessToken)
                            ?: return failure(ErrorCode.SERVER_ERROR, "MISSING_COURIER_ID")
                        val profile = CourierProfile(
                            id = courierId,
                            name = payload.name?.takeIf { it.isNotBlank() } ?: courierId,
                            email = payload.email,
                            phone = payload.phone,
                            vehicle = payload.vehicle,
                            appId = payload.appId ?: trimmed,
                        )
                        val expiresAt = resolveExpiryMs(
                            payload.expiresInSeconds,
                            payload.expiresAtIso,
                            timeProvider.now(),
                        )
                        // App-ID linked couriers must stay paired across restarts for auto-tracking,
                        // so the paired session is always remembered.
                        tokenStore.saveTokens(
                            accessToken = payload.accessToken,
                            refreshToken = payload.refreshToken,
                            expiresAtMs = expiresAt,
                            rememberMe = true,
                        )
                        localStore.saveProfile(profile)
                        AppResult.Success(profile)
                    }
                }
            }
        }
    }

    override suspend fun autoLink(deviceId: String): AppResult<CourierProfile> {
        val trimmed = deviceId.trim()
        if (trimmed.isEmpty()) {
            return failure(ErrorCode.VALIDATION, "MISSING_DEVICE_ID")
        }
        val request = AutoLinkRequestDto(deviceId = trimmed)
        return when (val response = safeApiCall(ApiOperation.AUTO_LINK) { api.autoLink(request) }) {
            is AppResult.Failure -> response
            is AppResult.Success -> {
                when (val parsed = ApiParsers.parseLogin(response.data, ApiOperation.AUTO_LINK)) {
                    is AppResult.Failure -> parsed
                    is AppResult.Success -> {
                        val payload = parsed.data
                        val courierId = payload.courierId?.takeIf { it.isNotBlank() }
                            ?: JwtUtils.subject(payload.accessToken)
                            ?: return failure(ErrorCode.SERVER_ERROR, "MISSING_COURIER_ID")
                        val profile = CourierProfile(
                            id = courierId,
                            name = payload.name?.takeIf { it.isNotBlank() } ?: courierId,
                            email = payload.email,
                            phone = payload.phone,
                            vehicle = payload.vehicle,
                            appId = payload.appId,
                        )
                        val expiresAt = resolveExpiryMs(
                            payload.expiresInSeconds,
                            payload.expiresAtIso,
                            timeProvider.now(),
                        )
                        // Auto-linked sessions must persist across restarts for auto-tracking.
                        tokenStore.saveTokens(
                            accessToken = payload.accessToken,
                            refreshToken = payload.refreshToken,
                            expiresAtMs = expiresAt,
                            rememberMe = true,
                        )
                        localStore.saveProfile(profile)
                        AppResult.Success(profile)
                    }
                }
            }
        }
    }

    override suspend fun logout() {
        tokenStore.clear()
        localStore.clear()
        runCatching { userDataCleaner.clearLocalUserData() }
    }

    override suspend fun currentCourierId(): String? {
        if (!tokenStore.hasAnySession()) return null
        return localStore.currentProfile()?.id
    }

    override suspend fun currentProfile(): CourierProfile? {
        if (!tokenStore.hasAnySession()) return null
        return localStore.currentProfile()
    }

    override fun observeProfile(): Flow<CourierProfile?> = localStore.profile

    override val sessionExpiredEvents: Flow<Unit> = eventBus.events

    private fun failure(code: ErrorCode, detail: String?): AppResult.Failure =
        AppResult.Failure(AppError(code = code, detail = detail))
}
