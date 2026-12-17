package com.couriertrack.network

import javax.inject.Inject
import javax.inject.Provider
import javax.inject.Singleton
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.Authenticator
import okhttp3.Request
import okhttp3.Response
import okhttp3.Route

/**
 * Handles HTTP 401 by refreshing the access token (through [TokenRefresher]) and retrying
 * the original request once. The refresher is injected lazily via [Provider] to avoid a
 * Dagger cycle (OkHttpClient -> Authenticator -> TokenRefresher -> ApiService -> OkHttpClient).
 */
@Singleton
class TokenAuthenticator @Inject constructor(
    private val refresher: Provider<TokenRefresher>,
    private val tokenProvider: TokenProvider,
) : Authenticator {

    private val refreshMutex = Mutex()

    override fun authenticate(route: Route?, response: Response): Request? {
        val path = response.request.url.encodedPath
        if (AuthEndpoints.isAuthFlowPath(path)) return null
        if (response.request.header(RETRY_HEADER) != null) return null
        if (responseCount(response) >= MAX_RETRIES) return null

        return runBlocking {
            withTimeoutOrNull(REFRESH_TIMEOUT_MS) {
                refreshMutex.withLock {
                    val requestToken = response.request.header("Authorization")
                        ?.removePrefix("Bearer ")?.trim()
                    val currentToken = tokenProvider.accessToken()?.trim()
                    // Another concurrent request may have refreshed the token already.
                    val tokenToUse = if (!currentToken.isNullOrBlank() && currentToken != requestToken) {
                        currentToken
                    } else {
                        if (!refresher.get().refresh()) return@withLock null
                        tokenProvider.accessToken()?.trim()
                    }
                    tokenToUse?.takeIf { it.isNotBlank() }?.let { newToken ->
                        response.request.newBuilder()
                            .header("Authorization", "Bearer $newToken")
                            .header(RETRY_HEADER, "1")
                            .build()
                    }
                }
            }
        }
    }

    private fun responseCount(response: Response): Int {
        var count = 1
        var prior = response.priorResponse
        while (prior != null && count < MAX_RETRIES + 1) {
            count++
            prior = prior.priorResponse
        }
        return count
    }

    companion object {
        private const val RETRY_HEADER = "X-CourierTrack-Retry"
        private const val MAX_RETRIES = 2
        private const val REFRESH_TIMEOUT_MS = 25_000L
    }
}
