package com.couriertrack.network

import com.couriertrack.network.dto.LoginResponseDto

/**
 * Implemented by the authentication module. Kept in network so OkHttp interceptors
 * and the auth layer stay decoupled.
 */
interface TokenProvider {
    fun accessToken(): String?
    fun hasRefreshToken(): Boolean
}

interface TokenRefresher {
    /** Refreshes the access token. Returns true on success, false when the session expired. */
    suspend fun refresh(): Boolean
}

/** Optional notifier so the auth layer can emit a "session expired" event. */
interface SessionExpiryNotifier {
    fun notifySessionExpired()
}

/** Used by [TokenRefresher] implementations to distinguish auth flows from business calls. */
object AuthEndpoints {
    fun isAuthFlowPath(path: String): Boolean =
        path.contains("/api/auth/login") ||
            path.contains("/api/auth/pair") ||
            path.contains("/api/auth/auto") ||
            path.contains("/api/auth/refresh")
}

internal fun LoginResponseDto.unwrap(): LoginResponseDto {
    var current = this
    var guard = 0
    while (current.data != null && guard < 3) {
        current = current.data!!
        guard++
    }
    return current
}
