package com.couriertrack.authentication

import com.couriertrack.authentication.storage.AuthLocalStore
import com.couriertrack.authentication.storage.SecureTokenStore
import com.couriertrack.common.format.Formatters
import com.couriertrack.common.result.AppResult
import com.couriertrack.common.result.ErrorCode
import com.couriertrack.common.time.TimeProvider
import com.couriertrack.network.ApiOperation
import com.couriertrack.network.ApiParsers
import com.couriertrack.network.api.CourierTrackApi
import com.couriertrack.network.TokenRefresher
import com.couriertrack.network.dto.RefreshRequestDto
import com.couriertrack.network.safeApiCall
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

@Singleton
class AuthSessionEventBus @Inject constructor() {
    private val _events = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    val events: Flow<Unit> = _events.asSharedFlow()

    fun notifySessionExpired() {
        _events.tryEmit(Unit)
    }
}

internal fun resolveExpiryMs(expiresInSeconds: Long?, expiresAtIso: String?, nowMs: Long): Long? {
    expiresInSeconds?.takeIf { it > 0 }?.let { return nowMs + it * 1000L }
    return Formatters.parseIsoToEpochMillis(expiresAtIso)
}

/**
 * Refreshes the access token with the refresh token. Only explicit auth rejections clear
 * the session; transient network failures keep tokens for a later retry.
 */
@Singleton
class AuthTokenRefresher @Inject constructor(
    private val api: CourierTrackApi,
    private val tokenStore: SecureTokenStore,
    private val localStore: AuthLocalStore,
    private val eventBus: AuthSessionEventBus,
    private val timeProvider: TimeProvider,
) : TokenRefresher {

    private val mutex = Mutex()

    override suspend fun refresh(): Boolean = mutex.withLock {
        val refreshToken = tokenStore.refreshToken()?.takeIf { it.isNotBlank() } ?: return@withLock false
        when (val response = safeApiCall(ApiOperation.REFRESH) { api.refresh(RefreshRequestDto(refreshToken)) }) {
            is AppResult.Failure -> {
                val code = response.error.code
                if (code == ErrorCode.TOKEN_EXPIRED || code == ErrorCode.INVALID_CREDENTIALS ||
                    code == ErrorCode.UNAUTHORIZED || code == ErrorCode.VALIDATION
                ) {
                    expireSession()
                }
                false
            }

            is AppResult.Success -> {
                when (val parsed = ApiParsers.parseLogin(response.data, ApiOperation.REFRESH)) {
                    is AppResult.Failure -> {
                        expireSession()
                        false
                    }

                    is AppResult.Success -> {
                        val payload = parsed.data
                        val expiresAt = resolveExpiryMs(payload.expiresInSeconds, payload.expiresAtIso, timeProvider.now())
                        tokenStore.updateTokens(
                            accessToken = payload.accessToken,
                            refreshToken = payload.refreshToken ?: refreshToken,
                            expiresAtMs = expiresAt,
                        )
                        true
                    }
                }
            }
        }
    }

    private suspend fun expireSession() {
        tokenStore.clear()
        localStore.clear()
        eventBus.notifySessionExpired()
    }
}
