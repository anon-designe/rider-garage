package com.couriertrack.network

import com.couriertrack.common.result.AppResult
import com.couriertrack.common.result.ErrorCode
import com.couriertrack.network.dto.LocationRequestDto
import com.couriertrack.network.dto.LoginRequestDto
import com.couriertrack.network.dto.LoginResponseDto
import com.google.gson.Gson
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NetworkContractTest {

    private val gson = Gson()

    private fun json(raw: String) = JsonParser.parseString(raw)

    private fun failureCode(result: AppResult<*>): ErrorCode? =
        (result as? AppResult.Failure)?.error?.code

    // --- ApiConfig ---

    @Test
    fun `base url requires https and normalizes trailing slash`() {
        assertEquals(
            "https://api.example.com/",
            ApiConfig.resolveBaseUrl("https://api.example.com", debug = false),
        )
        assertEquals(
            "https://api.example.com/v1/",
            ApiConfig.resolveBaseUrl("https://api.example.com/v1/", debug = true),
        )
    }

    @Test
    fun `http is only allowed for debug local or LAN hosts`() {
        assertEquals("http://localhost:8080/", ApiConfig.resolveBaseUrl("http://localhost:8080", debug = true))
        assertEquals("http://10.0.2.2:3000/", ApiConfig.resolveBaseUrl("http://10.0.2.2:3000/", debug = true))
        assertEquals("http://127.0.0.1:3000/", ApiConfig.resolveBaseUrl("http://127.0.0.1:3000", debug = true))
        assertEquals("http://192.168.1.20:8787/", ApiConfig.resolveBaseUrl("http://192.168.1.20:8787", debug = true))
        assertEquals("http://172.16.5.4:8787/", ApiConfig.resolveBaseUrl("http://172.16.5.4:8787/", debug = true))
        assertEquals("http://dev-pc.local:8787/", ApiConfig.resolveBaseUrl("http://dev-pc.local:8787/", debug = true))
        assertEquals("https://rider-garage-anon-s-projects4.vercel.app/", ApiConfig.resolveBaseUrl(ApiConfig.DEBUG_DEFAULT_BASE_URL, debug = true))
        assertEquals("https://rider-garage-anon-s-projects4.vercel.app/", ApiConfig.resolveBaseUrl(ApiConfig.DEFAULT_BASE_URL, debug = false))

        listOf(
            { ApiConfig.resolveBaseUrl("http://api.example.com/", debug = true) },
            { ApiConfig.resolveBaseUrl("http://192.168.1.20:8787/", debug = false) },
            { ApiConfig.resolveBaseUrl("http://172.32.0.1:8787/", debug = true) },
            { ApiConfig.resolveBaseUrl("http://localhost:8080/", debug = false) },
            { ApiConfig.resolveBaseUrl("http://10.0.2.2:3000/", debug = false) },
            { ApiConfig.resolveBaseUrl("ftp://api.example.com/", debug = true) },
            { ApiConfig.resolveBaseUrl("", debug = true) },
            { ApiConfig.resolveBaseUrl("not a url", debug = true) },
        ).forEach { block -> assertTrue(runCatching(block).isFailure) }
    }

    @Test
    fun `debug runtime override rewrites scheme host port and base path`() {
        val original = okhttp3.HttpUrl.Builder()
            .scheme("https").host("api.couriertrack.example").addPathSegment("api")
            .addPathSegment("auth").addPathSegment("login").build()
        val override = okhttp3.HttpUrl.Builder()
            .scheme("http").host("192.168.1.20").port(8787).addPathSegment("prefix").build()
        val rewritten = DynamicBaseUrlInterceptor.rewrite(original, override)
        assertEquals("http://192.168.1.20:8787/prefix/api/auth/login", rewritten.toString())

        val rootOverride = okhttp3.HttpUrl.Builder()
            .scheme("http").host("10.0.2.2").port(8787).build()
        assertEquals(
            "http://10.0.2.2:8787/api/auth/login",
            DynamicBaseUrlInterceptor.rewrite(original, rootOverride).toString(),
        )
    }

    // --- ApiErrorMapper ---

    @Test
    fun `http errors map to the right error codes`() {
        assertEquals(ErrorCode.INVALID_CREDENTIALS, ApiErrorMapper.fromHttpError(401, null, ApiOperation.LOGIN).code)
        assertEquals(ErrorCode.TOKEN_EXPIRED, ApiErrorMapper.fromHttpError(401, null, ApiOperation.REFRESH).code)
        assertEquals(ErrorCode.UNAUTHORIZED, ApiErrorMapper.fromHttpError(401, null, ApiOperation.LOCATION).code)
        assertEquals(ErrorCode.SESSION_ALREADY_ACTIVE, ApiErrorMapper.fromHttpError(409, null, ApiOperation.START_SESSION).code)
        assertEquals(ErrorCode.SESSION_EXPIRED, ApiErrorMapper.fromHttpError(410, null, ApiOperation.LOCATION).code)
        assertEquals(ErrorCode.SESSION_EXPIRED, ApiErrorMapper.fromHttpError(404, null, ApiOperation.END_SESSION).code)
        assertEquals(ErrorCode.SERVER_ERROR, ApiErrorMapper.fromHttpError(404, null, ApiOperation.LOCATION).code)
        assertEquals(ErrorCode.INVALID_CREDENTIALS, ApiErrorMapper.fromHttpError(400, null, ApiOperation.LOGIN).code)
        assertEquals(ErrorCode.VALIDATION, ApiErrorMapper.fromHttpError(422, null, ApiOperation.LOCATION).code)
        assertEquals(ErrorCode.SERVER_ERROR, ApiErrorMapper.fromHttpError(429, null, ApiOperation.LOCATION).code)
        assertEquals(ErrorCode.BACKEND_UNAVAILABLE, ApiErrorMapper.fromHttpError(503, null, ApiOperation.LOCATION).code)
        val error = ApiErrorMapper.fromHttpError(422, """{"error":{"message":"Bad GPS"}}""", ApiOperation.LOCATION)
        assertEquals(ErrorCode.VALIDATION, error.code)
        assertEquals("Bad GPS", error.detail)
        assertEquals(422, error.httpStatus)
    }

    @Test
    fun `extractMessage reads only short human messages`() {
        assertEquals("Invalid credentials", ApiErrorMapper.extractMessage("""{"message":"Invalid credentials"}"""))
        assertEquals("Nope", ApiErrorMapper.extractMessage("""{"error":"Nope"}"""))
        assertNull(ApiErrorMapper.extractMessage(null))
        assertNull(ApiErrorMapper.extractMessage("not json"))
        assertNull(ApiErrorMapper.extractMessage("""{"code":123}"""))
        assertNull(ApiErrorMapper.extractMessage("""{"message":{"nested":"object"}}"""))
    }

    // --- Login parsing ---

    @Test
    fun `login parser accepts flat and data-wrapped payloads`() {
        val dto = gson.fromJson(
            """{"success":true,"data":{"access_token":"access-1","refresh_token":"refresh-1","expires_in":3600,"courier":{"id":"c-1","name":"Nikos","email":"n@example.com"}}}""",
            LoginResponseDto::class.java,
        )
        val result = ApiParsers.parseLogin(dto, ApiOperation.LOGIN)
        val payload = (result as AppResult.Success).data
        assertEquals("access-1", payload.accessToken)
        assertEquals("refresh-1", payload.refreshToken)
        assertEquals(3600L, payload.expiresInSeconds)
        assertEquals("c-1", payload.courierId)
        assertEquals("Nikos", payload.name)
        assertEquals("n@example.com", payload.email)

        val flat = gson.fromJson(
            """{"token":"access-2","refreshToken":"refresh-2","courierId":"c-2","phone":"6900000000"}""",
            LoginResponseDto::class.java,
        )
        val flatPayload = (ApiParsers.parseLogin(flat, ApiOperation.LOGIN) as AppResult.Success).data
        assertEquals("access-2", flatPayload.accessToken)
        assertEquals("refresh-2", flatPayload.refreshToken)
        assertEquals("c-2", flatPayload.courierId)
        assertEquals("6900000000", flatPayload.phone)
    }

    @Test
    fun `login parser rejects negative acknowledgement and missing token`() {
        val rejected = gson.fromJson(
            """{"success":false,"message":"Wrong password"}""",
            LoginResponseDto::class.java,
        )
        assertEquals(ErrorCode.INVALID_CREDENTIALS, failureCode(ApiParsers.parseLogin(rejected, ApiOperation.LOGIN)))

        val wrappedRejected = gson.fromJson(
            """{"success":false,"message":"Bad refresh","data":{"access_token":"x"}}""",
            LoginResponseDto::class.java,
        )
        assertEquals(ErrorCode.TOKEN_EXPIRED, failureCode(ApiParsers.parseLogin(wrappedRejected, ApiOperation.REFRESH)))

        val noToken = gson.fromJson("""{"success":true}""", LoginResponseDto::class.java)
        assertEquals(ErrorCode.SERVER_ERROR, failureCode(ApiParsers.parseLogin(noToken, ApiOperation.LOGIN)))
        assertEquals(ErrorCode.SERVER_ERROR, failureCode(ApiParsers.parseLogin(null, ApiOperation.LOGIN)))
    }

    // --- Start session parsing ---

    @Test
    fun `start session parser accepts envelope and timestamp variants`() {
        val first = ApiParsers.parseStartSession(
            json("""{"success":true,"data":{"session_id":"s-1","started_at":"2026-01-15T10:00:00Z"}}"""),
        )
        val info = (first as AppResult.Success).data
        assertEquals("s-1", info.sessionId)
        assertEquals(1_768_471_200_000L, info.startedAtMs)

        val second = ApiParsers.parseStartSession(
            json("""{"sessionId":"s-2","startedAt":1768471200}"""),
        )
        val info2 = (second as AppResult.Success).data
        assertEquals("s-2", info2.sessionId)
        // seconds are normalized to milliseconds
        assertEquals(1_768_471_200_000L, info2.startedAtMs)

        val third = ApiParsers.parseStartSession(json("""{"data":{"id":"s-3","start":1768471200000}}"""))
        assertEquals("s-3", (third as AppResult.Success).data.sessionId)
        assertEquals(1_768_471_200_000L, third.data.startedAtMs)
    }

    @Test
    fun `start session parser treats explicit rejection and missing id as failures`() {
        assertEquals(
            ErrorCode.VALIDATION,
            failureCode(ApiParsers.parseStartSession(json("""{"success":false,"message":"Already running"}"""))),
        )
        assertEquals(
            ErrorCode.VALIDATION,
            failureCode(ApiParsers.parseStartSession(json("""{"data":{"accepted":false}}"""))),
        )
        assertEquals(
            ErrorCode.SERVER_ERROR,
            failureCode(ApiParsers.parseStartSession(json("""{"success":true,"data":{}}"""))),
        )
        assertEquals(ErrorCode.SERVER_ERROR, failureCode(ApiParsers.parseStartSession(null)))
    }

    // --- Acknowledgements ---

    @Test
    fun `acknowledgement accepts empty primitive and positive envelopes`() {
        assertTrue(ApiParsers.parseAcknowledgement(null, ApiOperation.LOCATION) is AppResult.Success)
        assertTrue(ApiParsers.parseAcknowledgement(json("null"), ApiOperation.LOCATION) is AppResult.Success)
        assertTrue(ApiParsers.parseAcknowledgement(json("\"ok\""), ApiOperation.END_SESSION) is AppResult.Success)
        assertTrue(ApiParsers.parseAcknowledgement(json("{}"), ApiOperation.LOCATION) is AppResult.Success)
        assertTrue(
            ApiParsers.parseAcknowledgement(
                json("""{"success":true,"data":{"accepted":true}}"""),
                ApiOperation.LOCATION,
            ) is AppResult.Success,
        )
    }

    @Test
    fun `acknowledgement never treats explicit negative responses as success`() {
        assertEquals(
            ErrorCode.VALIDATION,
            failureCode(ApiParsers.parseAcknowledgement(json("""{"success":false,"message":"Bad point"}"""), ApiOperation.LOCATION)),
        )
        assertEquals(
            ErrorCode.VALIDATION,
            failureCode(ApiParsers.parseAcknowledgement(json("""{"accepted":false}"""), ApiOperation.LOCATION)),
        )
        assertEquals(
            ErrorCode.VALIDATION,
            failureCode(ApiParsers.parseAcknowledgement(json("""{"ok":false}"""), ApiOperation.LOCATION)),
        )
        assertEquals(
            ErrorCode.VALIDATION,
            failureCode(ApiParsers.parseAcknowledgement(json("""{"data":{"status":"rejected"}}"""), ApiOperation.LOCATION)),
        )
        assertEquals(
            ErrorCode.SERVER_ERROR,
            failureCode(ApiParsers.parseAcknowledgement(json("""{"status":"failed"}"""), ApiOperation.END_SESSION)),
        )
        assertEquals(
            ErrorCode.SERVER_ERROR,
            failureCode(ApiParsers.parseAcknowledgement(json("\"unexpected\""), ApiOperation.LOCATION)),
        )
    }

    // --- History parsing ---

    @Test
    fun `history parser accepts arrays and common envelopes`() {
        val arrayRoot = ApiParsers.parseSessionHistory(
            json(
                """[{"session_id":"s-1","platform":"wolt","started_at":"2026-01-15T10:00:00Z","ended_at":"2026-01-15T10:30:00Z","duration_seconds":1800,"distance_meters":5200,"courier_id":"c-1"}]""",
            ),
            page = 1,
            pageSize = 20,
        )
        val page1 = (arrayRoot as AppResult.Success).data
        assertEquals(1, page1.items.size)
        assertFalse(page1.hasMore)
        val session = page1.items.first()
        assertEquals("s-1", session.sessionId)
        assertEquals(com.couriertrack.domain.model.DeliveryPlatform.WOLT, session.platform)
        assertEquals(1_800_000L, session.durationMs)
        assertEquals(5_200.0, session.distanceMeters!!, 0.001)
        assertEquals(com.couriertrack.domain.model.SessionSyncStatus.SYNCED, session.syncStatus)

        val envelope = ApiParsers.parseSessionHistory(
            json("""{"success":true,"data":{"items":[{"sessionId":"s-2","platform":"efood","startedAt":1768471200}],"has_more":true}}"""),
            page = 1,
            pageSize = 20,
        )
        val page2 = (envelope as AppResult.Success).data
        assertTrue(page2.hasMore)
        assertEquals("s-2", page2.items.first().sessionId)
        assertEquals(com.couriertrack.domain.model.DeliveryPlatform.EFOOD, page2.items.first().platform)
        // not ended yet -> pending sync locally
        assertEquals(com.couriertrack.domain.model.SessionSyncStatus.PENDING_SYNC, page2.items.first().syncStatus)

        val sessionsKey = ApiParsers.parseSessionHistory(
            json("""{"sessions":[{"session_id":"s-3","platform":"other","started_at":1768471200,"sync_status":"pending_sync"}],"total":45}"""),
            page = 1,
            pageSize = 20,
        )
        val page3 = (sessionsKey as AppResult.Success).data
        assertTrue(page3.hasMore)
        assertEquals(com.couriertrack.domain.model.SessionSyncStatus.PENDING_SYNC, page3.items.first().syncStatus)

        val pageThree = ApiParsers.parseSessionHistory(
            json("""{"sessions":[{"session_id":"s-4","started_at":1768471200}],"total":45,"page":3}"""),
            page = 3,
            pageSize = 20,
        )
        assertFalse((pageThree as AppResult.Success).data.hasMore)
    }

    @Test
    fun `history parser handles explicit failure and malformed payloads`() {
        assertEquals(
            ErrorCode.SERVER_ERROR,
            failureCode(ApiParsers.parseSessionHistory(json("""{"success":false,"message":"Down"}"""), 1, 20)),
        )
        assertEquals(
            ErrorCode.SERVER_ERROR,
            failureCode(ApiParsers.parseSessionHistory(json("""{"unexpected":true}"""), 1, 20)),
        )
        assertEquals(ErrorCode.SERVER_ERROR, failureCode(ApiParsers.parseSessionHistory(null, 1, 20)))
        // entries without an id or start time are skipped, not fabricated
        val partial = ApiParsers.parseSessionHistory(
            json("""[{"platform":"wolt"},{"session_id":"s-9","started_at":"2026-01-15T10:00:00Z"}]"""),
            1,
            20,
        )
        assertEquals(1, (partial as AppResult.Success).data.items.size)
        assertEquals("s-9", partial.data.items.first().sessionId)
    }

    // --- App ID pairing (provisional) ---

    @Test
    fun `pair endpoint is an auth flow path and maps errors`() {
        assertTrue(AuthEndpoints.isAuthFlowPath("/api/auth/pair"))
        assertFalse(AuthEndpoints.isAuthFlowPath("/api/tracking/location"))
        assertEquals(ErrorCode.DRIVER_NOT_FOUND, ApiErrorMapper.fromHttpError(404, null, ApiOperation.PAIR).code)
        assertEquals(ErrorCode.VALIDATION, ApiErrorMapper.fromHttpError(422, null, ApiOperation.PAIR).code)
        assertEquals(ErrorCode.VALIDATION, ApiErrorMapper.fromHttpError(400, null, ApiOperation.PAIR).code)
        assertEquals(ErrorCode.UNAUTHORIZED, ApiErrorMapper.fromHttpError(401, null, ApiOperation.PAIR).code)
        assertEquals(ErrorCode.UNAUTHORIZED, ApiErrorMapper.fromHttpError(403, null, ApiOperation.PAIR).code)
    }

    @Test
    fun `pair request serializes app_id and login parser reads app_id`() {
        val pair = gson.toJsonTree(com.couriertrack.network.dto.PairRequestDto(appId = "9874562")).asJsonObject
        assertEquals("9874562", pair["app_id"].asString)
        assertFalse(pair.has("device_id"))

        val dto = gson.fromJson(
            """{"success":true,"data":{"access_token":"a","refresh_token":"r","expires_in":3600,"courier":{"id":"c-9","name":"Younis","app_id":"9874562"}}}""",
            LoginResponseDto::class.java,
        )
        val payload = (ApiParsers.parseLogin(dto, ApiOperation.PAIR) as AppResult.Success).data
        assertEquals("c-9", payload.courierId)
        assertEquals("9874562", payload.appId)

        val flat = gson.fromJson(
            """{"token":"a","appId":"9874562","courierId":"c-9","name":"Younis"}""",
            LoginResponseDto::class.java,
        )
        assertEquals("9874562", (ApiParsers.parseLogin(flat, ApiOperation.PAIR) as AppResult.Success).data.appId)

        val rejected = gson.fromJson(
            """{"success":false,"message":"App ID invalid"}""",
            LoginResponseDto::class.java,
        )
        assertEquals(ErrorCode.VALIDATION, failureCode(ApiParsers.parseLogin(rejected, ApiOperation.PAIR)))
    }

    @Test
    fun `auto link endpoint is an auth flow path and serializes device_id`() {
        assertTrue(AuthEndpoints.isAuthFlowPath("/api/auth/auto"))
        val auto = gson.toJsonTree(com.couriertrack.network.dto.AutoLinkRequestDto(deviceId = "dev-1")).asJsonObject
        assertEquals("dev-1", auto["device_id"].asString)

        val dto = gson.fromJson(
            """{"success":true,"data":{"access_token":"a","refresh_token":"r","expires_in":3600,"courier":{"id":"c-1","name":"Younis","app_id":"7907285"}}}""",
            LoginResponseDto::class.java,
        )
        val payload = (ApiParsers.parseLogin(dto, ApiOperation.AUTO_LINK) as AppResult.Success).data
        assertEquals("c-1", payload.courierId)
        assertEquals("7907285", payload.appId)

        val rejected = gson.fromJson(
            """{"success":false,"message":"Multiple drivers configured"}""",
            LoginResponseDto::class.java,
        )
        assertEquals(ErrorCode.VALIDATION, failureCode(ApiParsers.parseLogin(rejected, ApiOperation.AUTO_LINK)))
    }

    // --- DTO serialization ---

    @Test
    fun `request DTOs serialize the provisional contract field names`() {
        val location = gson.toJsonTree(
            LocationRequestDto(
                courierId = "c-1",
                sessionId = "s-1",
                platform = "wolt",
                latitude = 37.9838,
                longitude = 23.7275,
                accuracy = 12.5,
                speed = 4.2,
                bearing = null,
                altitude = null,
                timestamp = "2026-01-15T10:00:00Z",
            ),
        ).asJsonObject
        assertEquals("c-1", location["courier_id"].asString)
        assertEquals("s-1", location["session_id"].asString)
        assertEquals("wolt", location["platform"].asString)
        assertEquals(37.9838, location["latitude"].asDouble, 0.00001)
        assertEquals(23.7275, location["longitude"].asDouble, 0.00001)
        assertEquals(12.5, location["accuracy"].asDouble, 0.00001)
        assertEquals(4.2, location["speed"].asDouble, 0.00001)
        assertEquals("2026-01-15T10:00:00Z", location["timestamp"].asString)
        assertFalse(location.has("bearing"))
        assertFalse(location.has("altitude"))

        val login = gson.toJsonTree(LoginRequestDto(email = "a@b.gr", phone = null, password = "secret"))
            .asJsonObject
        assertEquals("a@b.gr", login["email"].asString)
        assertEquals("secret", login["password"].asString)
        assertFalse(login.has("phone"))
        assertNotNull(login["password"])
    }
}
