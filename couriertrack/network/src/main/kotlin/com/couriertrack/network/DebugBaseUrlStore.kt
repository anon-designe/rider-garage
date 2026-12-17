package com.couriertrack.network

import android.content.Context
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Runtime base-URL override for local development against the bundled backend
 * (emulator host `http://10.0.2.2:8787/` or a LAN PC such as `http://192.168.1.20:8787/`).
 *
 * Only active in debug builds: release builds never read the preference and always use the
 * compile-time HTTPS base URL. Values are validated with [ApiConfig.resolveBaseUrl] before
 * being persisted, so arbitrary cleartext/public HTTP hosts are still rejected.
 */
@Singleton
class DebugBaseUrlStore @Inject constructor(
    @ApplicationContext context: Context,
) {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private val _overrideUrl = MutableStateFlow(readStoredOverride())
    val overrideUrl: StateFlow<String?> = _overrideUrl.asStateFlow()

    val isDebugBuild: Boolean get() = BuildConfig.DEBUG

    /** Base URL compiled into this build (validated) - the default when no override is set. */
    val defaultBaseUrl: String
        get() = ApiConfig.resolveBaseUrl(BuildConfig.API_BASE_URL, BuildConfig.DEBUG)

    /**
     * Validates and stores [raw] as the runtime override. An empty value clears the override.
     * Returns the normalized active URL, or null when the input is not an acceptable URL.
     */
    fun setOverride(raw: String): String? {
        if (!BuildConfig.DEBUG) return null
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) {
            clear()
            return defaultBaseUrl
        }
        val normalized = runCatching { ApiConfig.resolveBaseUrl(trimmed, debug = true) }.getOrNull()
            ?: return null
        prefs.edit().putString(KEY_OVERRIDE_URL, normalized).apply()
        _overrideUrl.value = normalized
        return normalized
    }

    /** Removes the runtime override so the compiled-in default is used again. */
    fun clear() {
        if (!BuildConfig.DEBUG) return
        if (prefs.contains(KEY_OVERRIDE_URL)) prefs.edit().remove(KEY_OVERRIDE_URL).apply()
        _overrideUrl.value = null
    }

    private fun readStoredOverride(): String? {
        if (!BuildConfig.DEBUG) return null
        val raw = prefs.getString(KEY_OVERRIDE_URL, null) ?: return null
        return runCatching { ApiConfig.resolveBaseUrl(raw, debug = true) }.getOrNull()
    }

    private companion object {
        const val PREFS_NAME = "couriertrack_debug"
        const val KEY_OVERRIDE_URL = "api_base_url_override"
    }
}
