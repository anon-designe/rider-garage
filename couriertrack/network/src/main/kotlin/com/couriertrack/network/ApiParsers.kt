package com.couriertrack.network

import com.couriertrack.common.format.Formatters
import com.couriertrack.common.result.AppError
import com.couriertrack.common.result.AppResult
import com.couriertrack.common.result.ErrorCode
import com.couriertrack.domain.model.DeliveryPlatform
import com.couriertrack.domain.model.SessionSyncStatus
import com.couriertrack.domain.model.TrackingSession
import com.couriertrack.network.dto.LoginPayload
import com.couriertrack.network.dto.LoginResponseDto
import com.google.gson.JsonArray
import com.google.gson.JsonElement
import com.google.gson.JsonObject

data class SessionStartInfo(val sessionId: String, val startedAtMs: Long?)

data class SessionHistoryPayload(
    val items: List<TrackingSession>,
    val hasMore: Boolean,
)

/**
 * Tolerant parsers for provisional backend responses. Explicit negative acknowledgements
 * (`success=false`, `accepted=false`, `status=failed`) are treated as failures so we never
 * pretend a location was received when the server rejected it.
 */
object ApiParsers {

    private const val EPOCH_MILLIS_THRESHOLD = 100_000_000_000L

    fun parseLogin(dto: LoginResponseDto?, operation: ApiOperation): AppResult<LoginPayload> {
        if (dto == null) return failure(ErrorCode.SERVER_ERROR, "Empty login response")
        val root = dto.unwrap()
        if (dto.success == false || root.success == false) {
            val code = when (operation) {
                ApiOperation.LOGIN -> ErrorCode.INVALID_CREDENTIALS
                ApiOperation.PAIR, ApiOperation.AUTO_LINK -> ErrorCode.VALIDATION
                else -> ErrorCode.TOKEN_EXPIRED
            }
            return failure(code, root.message ?: dto.message ?: "Request was rejected")
        }
        val accessToken = root.accessToken?.takeIf { it.isNotBlank() }
            ?: return failure(ErrorCode.SERVER_ERROR, "Missing access token in response")
        val courier = root.courier
        val payload = LoginPayload(
            accessToken = accessToken,
            refreshToken = root.refreshToken?.takeIf { it.isNotBlank() },
            expiresInSeconds = root.expiresInSeconds?.takeIf { it > 0 },
            expiresAtIso = root.expiresAt,
            courierId = root.courierId ?: courier?.id,
            name = root.name ?: courier?.name,
            email = root.email ?: courier?.email,
            phone = root.phone ?: courier?.phone,
            vehicle = root.vehicle ?: courier?.vehicle ?: courier?.vehicleType,
            appId = (root.appId ?: courier?.appId)?.trim()?.takeIf { it.isNotBlank() },
        )
        return AppResult.Success(payload)
    }

    fun parseStartSession(root: JsonElement?): AppResult<SessionStartInfo> {
        val obj = unwrapData(root)
            ?: return failure(ErrorCode.SERVER_ERROR, "Invalid start session response")
        if (isExplicitFailure(obj)) {
            return failure(ErrorCode.VALIDATION, obj.messageText() ?: "Session start rejected")
        }
        val id = obj.stringOrNull("session_id", "sessionId", "id")
            ?: return failure(ErrorCode.SERVER_ERROR, "Missing session_id in response")
        val startedAt = parseTimestampField(obj, "started_at", "startedAt", "start_time", "startTime", "start")
        return AppResult.Success(SessionStartInfo(id, startedAt))
    }

    /** For POST /tracking/location and POST /tracking/sessions/end. HTTP 2xx + no explicit rejection. */
    fun parseAcknowledgement(root: JsonElement?, operation: ApiOperation): AppResult<Unit> {
        if (root == null || root.isJsonNull) return AppResult.Success(Unit)
        if (root.isJsonPrimitive && root.asJsonPrimitive.isString) {
            val text = root.asString.trim().lowercase()
            if (text.isEmpty()) return AppResult.Success(Unit)
            if (text == "ok" || text == "accepted" || text == "success") return AppResult.Success(Unit)
            return failure(ErrorCode.SERVER_ERROR, "Unrecognised acknowledgement")
        }
        val obj = unwrapData(root) ?: return failure(ErrorCode.SERVER_ERROR, "Invalid acknowledgement payload")
        if (isExplicitFailure(obj)) {
            val message = obj.messageText()
            val code = if (operation == ApiOperation.END_SESSION) ErrorCode.SERVER_ERROR else ErrorCode.VALIDATION
            return failure(code, message ?: "Server rejected the request")
        }
        return AppResult.Success(Unit)
    }

    fun parseSessionHistory(root: JsonElement?, page: Int, pageSize: Int): AppResult<SessionHistoryPayload> {
        if (root == null || root.isJsonNull) return failure(ErrorCode.SERVER_ERROR, "Empty session history response")
        val itemsArray: JsonArray
        var explicitHasMore: Boolean? = null
        var explicitTotal: Int? = null
        var explicitPageSize: Int? = null

        when {
            root.isJsonArray -> itemsArray = root.asJsonArray
            root.isJsonObject -> {
                val obj = root.asJsonObject
                val container = when {
                    obj.get("items")?.isJsonArray == true -> obj
                    obj.get("sessions")?.isJsonArray == true -> obj
                    obj.get("data")?.isJsonArray == true -> obj
                    obj.get("data")?.isJsonObject == true -> obj.getAsJsonObject("data")
                    else -> null
                } ?: return failure(ErrorCode.SERVER_ERROR, "Unrecognised session history envelope")
                if (container !== obj && isExplicitFailure(container)) {
                    return failure(ErrorCode.SERVER_ERROR, container.messageText())
                }
                itemsArray = (container.get("items") ?: container.get("sessions") ?: container.get("data"))?.asJsonArray
                    ?: return failure(ErrorCode.SERVER_ERROR, "Missing sessions list")
                explicitHasMore = (container.boolOrNull("has_more") ?: container.boolOrNull("hasMore")
                    ?: obj.boolOrNull("has_more") ?: obj.boolOrNull("hasMore"))
                explicitTotal = (container.intOrNull("total") ?: obj.intOrNull("total"))
                explicitPageSize = (container.intOrNull("page_size") ?: container.intOrNull("pageSize"))
            }

            else -> return failure(ErrorCode.SERVER_ERROR, "Invalid session history payload")
        }

        val parsed = itemsArray.mapNotNull { element ->
            element.takeIf { it.isJsonObject }?.asJsonObject?.let { parseSession(it) }
        }
        val effectivePageSize = (explicitPageSize ?: pageSize).coerceAtLeast(1)
        val hasMore = explicitHasMore ?: run {
            val total = explicitTotal
            if (total != null) page * effectivePageSize < total else parsed.size >= effectivePageSize
        }
        return AppResult.Success(SessionHistoryPayload(parsed, hasMore))
    }

    private fun parseSession(obj: JsonObject): TrackingSession? {
        val id = obj.stringOrNull("session_id", "sessionId", "id")?.takeIf { it.isNotBlank() } ?: return null
        val platform = DeliveryPlatform.fromApiValue(obj.stringOrNull("platform", "delivery_platform"))
            ?: DeliveryPlatform.OTHER
        val startedAt = parseTimestampField(obj, "started_at", "startedAt", "start_time", "startTime", "start") ?: return null
        var endedAt = parseTimestampField(obj, "ended_at", "endedAt", "end_time", "endTime", "end")
        var durationMs = parseDurationMs(obj)
        if (endedAt == null && durationMs != null) endedAt = startedAt + durationMs
        if (durationMs == null && endedAt != null) durationMs = (endedAt - startedAt).coerceAtLeast(0L)
        val distance = parseDoubleField(obj, "total_distance_meters", "totalDistanceMeters", "total_distance", "distance", "distance_meters")
            ?: parseDoubleField(obj, "total_distance_km", "distanceKm")?.times(1000.0)
        val rawStatus = obj.stringOrNull("sync_status", "syncStatus")?.trim()?.lowercase()
        val syncStatus = when (rawStatus) {
            "pending", "pending_sync", "pending_end", "local", "unsynced" ->
                if (rawStatus == "local") SessionSyncStatus.LOCAL_ONLY else SessionSyncStatus.PENDING_SYNC
            else -> if (endedAt == null) SessionSyncStatus.PENDING_SYNC else SessionSyncStatus.SYNCED
        }
        val courierId = obj.stringOrNull("courier_id", "courierId")
        return TrackingSession(
            sessionId = id,
            platform = platform,
            startedAtMs = startedAt,
            endedAtMs = endedAt,
            durationMs = durationMs,
            distanceMeters = distance,
            syncStatus = syncStatus,
            courierId = courierId,
        )
    }

    private fun parseDurationMs(obj: JsonObject): Long? {
        parseDoubleField(obj, "duration_ms", "durationMs")?.let { return it.toLong().coerceAtLeast(0L) }
        parseDoubleField(obj, "duration_seconds", "durationSeconds", "duration")?.let {
            return (it * 1000.0).toLong().coerceAtLeast(0L)
        }
        return null
    }

    fun parseTimestamp(element: JsonElement?): Long? {
        if (element == null || element.isJsonNull) return null
        if (element.isJsonPrimitive) {
            val primitive = element.asJsonPrimitive
            if (primitive.isNumber) return normalizeEpoch(primitive.asDouble.toLong())
            if (primitive.isString) {
                val text = primitive.asString.trim()
                if (text.isEmpty()) return null
                text.toLongOrNull()?.let { return normalizeEpoch(it) }
                text.toDoubleOrNull()?.let { return normalizeEpoch(it.toLong()) }
                return Formatters.parseIsoToEpochMillis(text)
            }
        }
        return null
    }

    private fun normalizeEpoch(value: Long): Long? {
        if (value <= 0) return null
        return if (value < EPOCH_MILLIS_THRESHOLD) value * 1000L else value
    }

    private fun parseTimestampField(obj: JsonObject, vararg names: String): Long? {
        for (name in names) {
            obj.get(name)?.let { parsed -> parseTimestamp(parsed)?.let { return it } }
        }
        return null
    }

    private fun parseDoubleField(obj: JsonObject, vararg names: String): Double? {
        for (name in names) {
            val value = obj.get(name) ?: continue
            if (value.isJsonPrimitive && value.asJsonPrimitive.isNumber) return value.asDouble
            if (value.isJsonPrimitive && value.asJsonPrimitive.isString) {
                value.asString.trim().toDoubleOrNull()?.let { return it }
            }
        }
        return null
    }

    private fun unwrapData(root: JsonElement?): JsonObject? {
        if (root == null || root.isJsonNull) return null
        var current: JsonElement = root
        var guard = 0
        while (current.isJsonObject && guard < 3) {
            val obj = current.asJsonObject
            val data = obj.get("data")
            if (data != null && (data.isJsonObject || data.isJsonArray)) {
                if (data.isJsonObject) {
                    current = data
                    guard++
                    continue
                }
            }
            return obj
        }
        return current.takeIf { it.isJsonObject }?.asJsonObject
    }

    private fun isExplicitFailure(obj: JsonObject): Boolean {
        if (obj.boolOrNull("success") == false || obj.boolOrNull("accepted") == false || obj.boolOrNull("ok") == false) {
            return true
        }
        val status = obj.stringOrNull("status")?.trim()?.lowercase()
        return status == "failed" || status == "rejected" || status == "error"
    }

    private fun JsonObject.stringOrNull(vararg names: String): String? {
        for (name in names) {
            val value = get(name) ?: continue
            if (value.isJsonPrimitive) {
                val text = value.asString
                if (text.isNotBlank()) return text
            }
        }
        return null
    }

    private fun JsonObject.boolOrNull(name: String): Boolean? {
        val value = get(name) ?: return null
        if (!value.isJsonPrimitive || !value.asJsonPrimitive.isBoolean) return null
        return value.asBoolean
    }

    private fun JsonObject.intOrNull(name: String): Int? {
        val value = get(name) ?: return null
        if (!value.isJsonPrimitive || !value.asJsonPrimitive.isNumber) return null
        return runCatching { value.asInt }.getOrNull()
    }

    private fun JsonObject.messageText(): String? =
        stringOrNull("message", "detail", "error", "error_message")?.take(200)

    private fun failure(code: ErrorCode, detail: String?): AppResult.Failure =
        AppResult.Failure(AppError(code = code, detail = detail))
}
