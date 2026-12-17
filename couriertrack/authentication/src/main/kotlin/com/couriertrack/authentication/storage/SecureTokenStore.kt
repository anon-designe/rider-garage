package com.couriertrack.authentication.storage

import android.content.Context
import com.couriertrack.authentication.security.KeystoreCipher
import com.couriertrack.network.TokenProvider
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Holds access/refresh tokens in memory and, when "Remember me" was selected, persists them
 * encrypted with an Android Keystore key. When "Remember me" is off tokens stay in memory
 * only and disappear when the process dies.
 */
@Singleton
class SecureTokenStore @Inject constructor(
    @ApplicationContext context: Context,
    private val cipher: KeystoreCipher,
) : TokenProvider {

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private var accessToken: String? = null
    private var refreshToken: String? = null
    private var expiresAtMs: Long? = null

    init {
        loadPersisted()
    }

    @Synchronized
    fun saveTokens(accessToken: String, refreshToken: String?, expiresAtMs: Long?, rememberMe: Boolean) {
        this.accessToken = accessToken
        this.refreshToken = refreshToken
        this.expiresAtMs = expiresAtMs
        if (rememberMe) {
            persist(accessToken, refreshToken, expiresAtMs)
        } else {
            prefs.edit().clear().apply()
        }
    }

    /** Updates tokens after a refresh, preserving whether the session was remembered. */
    @Synchronized
    fun updateTokens(accessToken: String, refreshToken: String?, expiresAtMs: Long?) {
        this.accessToken = accessToken
        if (refreshToken != null) this.refreshToken = refreshToken
        this.expiresAtMs = expiresAtMs
        if (prefs.getBoolean(KEY_PERSISTED, false)) {
            persist(accessToken, this.refreshToken, expiresAtMs)
        }
    }

    @Synchronized
    fun clear() {
        accessToken = null
        refreshToken = null
        expiresAtMs = null
        prefs.edit().clear().apply()
    }

    @Synchronized
    override fun accessToken(): String? = accessToken

    @Synchronized
    override fun hasRefreshToken(): Boolean = !refreshToken.isNullOrBlank()

    @Synchronized
    fun refreshToken(): String? = refreshToken

    @Synchronized
    fun expiresAtMs(): Long? = expiresAtMs

    @Synchronized
    fun hasAnySession(): Boolean = !accessToken.isNullOrBlank() || !refreshToken.isNullOrBlank()

    @Synchronized
    fun isAccessTokenExpired(nowMs: Long, skewMs: Long = EXPIRY_SKEW_MS): Boolean {
        val expires = expiresAtMs ?: return false
        return nowMs + skewMs >= expires
    }

    private fun persist(accessToken: String, refreshToken: String?, expiresAtMs: Long?) {
        runCatching {
            val editor = prefs.edit()
                .putBoolean(KEY_PERSISTED, true)
                .putString(KEY_ACCESS, cipher.encrypt(accessToken))
            if (refreshToken != null) {
                editor.putString(KEY_REFRESH, cipher.encrypt(refreshToken))
            } else {
                editor.remove(KEY_REFRESH)
            }
            if (expiresAtMs != null) editor.putLong(KEY_EXPIRES_AT, expiresAtMs) else editor.remove(KEY_EXPIRES_AT)
            editor.apply()
        }.onFailure {
            // If encryption is unavailable, fail closed: never write plaintext tokens.
            prefs.edit().clear().apply()
        }
    }

    private fun loadPersisted() {
        if (!prefs.getBoolean(KEY_PERSISTED, false)) return
        val loadedAccess = prefs.getString(KEY_ACCESS, null)?.let { cipher.decrypt(it) }
        val loadedRefresh = prefs.getString(KEY_REFRESH, null)?.let { cipher.decrypt(it) }
        if (loadedAccess.isNullOrBlank() && loadedRefresh.isNullOrBlank()) {
            prefs.edit().clear().apply()
            return
        }
        accessToken = loadedAccess?.takeIf { it.isNotBlank() }
        refreshToken = loadedRefresh?.takeIf { it.isNotBlank() }
        expiresAtMs = prefs.getLong(KEY_EXPIRES_AT, 0L).takeIf { it > 0L }
    }

    private companion object {
        const val PREFS_NAME = "couriertrack_secure_tokens"
        const val KEY_PERSISTED = "session_persisted"
        const val KEY_ACCESS = "access_token"
        const val KEY_REFRESH = "refresh_token"
        const val KEY_EXPIRES_AT = "expires_at_ms"
        const val EXPIRY_SKEW_MS = 30_000L
    }
}
