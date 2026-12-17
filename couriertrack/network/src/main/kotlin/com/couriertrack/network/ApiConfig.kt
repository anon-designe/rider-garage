package com.couriertrack.network

import java.net.URI

/**
 * Central API configuration.
 *
 * PROVISIONAL CONTRACT: endpoints are defined in [com.couriertrack.network.api.CourierTrackApi]
 * and match the temporarily assumed backend contract. Replace paths/DTOs here and in
 * `dto/` when the production API documentation is provided.
 *
 * The compile-time default base URL is injected from Gradle (see `network/build.gradle.kts`):
 * both build types default to the hosted HTTPS backend at `https://rider-garage-anon-s-projects4.vercel.app/`
 * (deployed together with the Rider Garage website), so the app works without a local PC server.
 * An HTTPS URL is always required; HTTP is tolerated only in debug builds and only for local /
 * LAN development hosts (loopback, private IPv4 ranges, `10.0.2.2`, `localhost`, `*.local`).
 *
 * Debug builds can also override the base URL at runtime (Settings -> Connection (debug)) or at
 * build time with `-PCOURIERTRACK_DEBUG_API_BASE_URL=...` (both validated through
 * [resolveBaseUrl]).
 */
object ApiConfig {
    const val PRODUCTION_BASE_URL = "https://rider-garage-anon-s-projects4.vercel.app/"
    const val DEFAULT_BASE_URL = PRODUCTION_BASE_URL
    const val DEBUG_DEFAULT_BASE_URL = PRODUCTION_BASE_URL

    fun resolveBaseUrl(configured: String, debug: Boolean): String {
        val trimmed = configured.trim()
        require(trimmed.isNotEmpty()) { "API base URL is empty" }
        val normalized = if (trimmed.endsWith("/")) trimmed else "$trimmed/"
        val uri = URI(normalized)
        val scheme = uri.scheme?.lowercase()
        val host = uri.host?.lowercase()
        require(host != null && host.isNotEmpty()) { "API base URL has no host: '$configured'" }
        val isHttps = scheme == "https"
        val isDebugCleartext = debug && scheme == "http" && isLocalOrLanHost(host)
        require(isHttps || isDebugCleartext) {
            "CourierTrack API must use HTTPS. Refusing base URL with scheme '$scheme'."
        }
        return normalized
    }

    /** True when the URL is acceptable for the given build type; never throws. */
    fun isValidBaseUrl(configured: String, debug: Boolean): Boolean =
        runCatching { resolveBaseUrl(configured, debug) }.isSuccess

    /**
     * Loopback, emulator host and LAN ranges are the only hosts allowed to use plain HTTP,
     * and only in debug builds. Public hosts always require HTTPS.
     */
    internal fun isLocalOrLanHost(host: String): Boolean {
        val lower = host.lowercase().trimEnd('.')
        if (lower == "localhost" || lower.endsWith(".local")) return true
        val parts = lower.split('.')
        if (parts.size != 4) return false
        val octets = parts.map { it.toIntOrNull() ?: return false }
        if (octets.any { it !in 0..255 }) return false
        return when (octets[0]) {
            10 -> true // 10.0.0.0/8 (includes the emulator host alias 10.0.2.2)
            127 -> true // loopback
            172 -> octets[1] in 16..31 // 172.16.0.0/12
            192 -> octets[1] == 168 // 192.168.0.0/16
            else -> false
        }
    }
}
