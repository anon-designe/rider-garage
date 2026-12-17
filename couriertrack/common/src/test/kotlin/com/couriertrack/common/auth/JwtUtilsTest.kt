package com.couriertrack.common.auth

import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class JwtUtilsTest {

    private fun token(payload: String): String {
        val encoder = Base64.getUrlEncoder().withoutPadding()
        val header = encoder.encodeToString("""{"alg":"HS256","typ":"JWT"}""".toByteArray())
        val body = encoder.encodeToString(payload.toByteArray())
        return "$header.$body.signature"
    }

    @Test
    fun `extracts string and numeric claims`() {
        val jwt = token("""{"sub":"courier_42","courier_id":"c-7","exp":1700000000,"admin":true}""")
        assertEquals("courier_42", JwtUtils.subject(jwt))
        assertEquals("c-7", JwtUtils.claim(jwt, listOf("courier_id")))
        assertEquals("1700000000", JwtUtils.claim(jwt, listOf("exp")))
        assertEquals("c-7", JwtUtils.claim(jwt, listOf("missing", "courier_id")))
    }

    @Test
    fun `numeric subject is supported`() {
        val jwt = token("""{"user_id":12345}""")
        assertEquals("12345", JwtUtils.subject(jwt))
    }

    @Test
    fun `malformed tokens are ignored safely`() {
        assertNull(JwtUtils.payloadJson(null))
        assertNull(JwtUtils.payloadJson(""))
        assertNull(JwtUtils.payloadJson("not-a-jwt"))
        assertNull(JwtUtils.payloadJson("only-one-part"))
        assertNull(JwtUtils.payloadJson("a.%%%invalid%%%.c"))
        assertNull(JwtUtils.subject(null))
        assertNull(JwtUtils.claim(token("""{"sub":"x"}"""), listOf("absent")))
    }
}
