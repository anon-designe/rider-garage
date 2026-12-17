package com.couriertrack.common.auth

import java.util.Base64

/** Minimal, dependency-free JWT payload helper (used only as a fallback for missing courier_id). */
object JwtUtils {
    fun payloadJson(token: String?): String? {
        if (token.isNullOrBlank()) return null
        val parts = token.split('.')
        if (parts.size < 2) return null
        return runCatching {
            val decoded = Base64.getUrlDecoder().decode(parts[1])
            String(decoded, Charsets.UTF_8)
        }.getOrNull()
    }

    /** Extracts a string claim with a very small regex so we don't need a JSON parser here. */
    fun claim(token: String?, names: List<String>): String? {
        val payload = payloadJson(token) ?: return null
        for (name in names) {
            val regex = Regex("\"${Regex.escape(name)}\"\\s*:\\s*\"([^\"]+)\"")
            val value = regex.find(payload)?.groupValues?.getOrNull(1)
            if (!value.isNullOrBlank()) return value
            val numeric = Regex("\"${Regex.escape(name)}\"\\s*:\\s*(\\d+)").find(payload)?.groupValues?.getOrNull(1)
            if (!numeric.isNullOrBlank()) return numeric
        }
        return null
    }

    fun subject(token: String?): String? = claim(token, listOf("sub", "courier_id", "courierId", "user_id", "userId"))
}
