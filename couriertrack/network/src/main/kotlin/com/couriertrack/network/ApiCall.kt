package com.couriertrack.network

import com.couriertrack.common.result.AppError
import com.couriertrack.common.result.ErrorCode
import com.google.gson.JsonElement
import com.google.gson.JsonParser
import java.util.concurrent.CancellationException
import kotlinx.coroutines.CancellationException as CoroutineCancellationException
import retrofit2.Response
import java.io.IOException

enum class ApiOperation { LOGIN, PAIR, AUTO_LINK, REFRESH, START_SESSION, LOCATION, END_SESSION, HISTORY }

object ApiErrorMapper {

    fun fromHttpError(status: Int, body: String?, operation: ApiOperation): AppError {
        val detail = extractMessage(body)
        val code = when {
            status == 401 || status == 403 -> when (operation) {
                ApiOperation.LOGIN -> ErrorCode.INVALID_CREDENTIALS
                ApiOperation.PAIR -> ErrorCode.UNAUTHORIZED
                ApiOperation.REFRESH -> ErrorCode.TOKEN_EXPIRED
                else -> ErrorCode.UNAUTHORIZED
            }

            status == 409 -> ErrorCode.SESSION_ALREADY_ACTIVE
            status == 410 -> ErrorCode.SESSION_EXPIRED
            status == 404 && operation == ApiOperation.END_SESSION -> ErrorCode.SESSION_EXPIRED
            status == 404 && operation == ApiOperation.PAIR -> ErrorCode.DRIVER_NOT_FOUND
            status == 400 || status == 422 ->
                if (operation == ApiOperation.LOGIN) ErrorCode.INVALID_CREDENTIALS else ErrorCode.VALIDATION

            status == 408 || status == 429 -> ErrorCode.SERVER_ERROR
            status in 500..599 -> ErrorCode.BACKEND_UNAVAILABLE
            else -> ErrorCode.SERVER_ERROR
        }
        return AppError(code = code, detail = detail, httpStatus = status)
    }

    /** Reads only a short, non-sensitive human message from the error body. */
    fun extractMessage(body: String?): String? {
        if (body.isNullOrBlank()) return null
        return runCatching {
            val root = JsonParser.parseString(body)
            if (!root.isJsonObject) return null
            val obj = root.asJsonObject
            val direct = listOf("message", "detail", "error", "error_message")
                .firstNotNullOfOrNull { key ->
                    val value = obj.get(key)
                    if (value != null && value.isJsonPrimitive) value.asString else null
                }
            val nested = if (direct == null) {
                obj.get("error")?.takeIf { it.isJsonObject }?.asJsonObject?.get("message")
                    ?.takeIf { it.isJsonPrimitive }?.asString
            } else null
            (direct ?: nested)?.take(200)
        }.getOrNull()
    }
}

/** Wraps Retrofit calls, mapping HTTP and transport failures to [AppError]. */
suspend fun <T> safeApiCall(
    operation: ApiOperation,
    block: suspend () -> Response<T>,
): com.couriertrack.common.result.AppResult<T> {
    return try {
        val response = block()
        if (response.isSuccessful) {
            val body = response.body()
            if (body == null) {
                com.couriertrack.common.result.AppResult.Failure(
                    AppError(ErrorCode.SERVER_ERROR, "Empty response body"),
                )
            } else {
                com.couriertrack.common.result.AppResult.Success(body)
            }
        } else {
            val rawBody = runCatching { response.errorBody()?.string() }.getOrNull()
            com.couriertrack.common.result.AppResult.Failure(
                ApiErrorMapper.fromHttpError(response.code(), rawBody, operation),
            )
        }
    } catch (e: CoroutineCancellationException) {
        throw e
    } catch (e: CancellationException) {
        throw e
    } catch (e: IOException) {
        com.couriertrack.common.result.AppResult.Failure(AppError(ErrorCode.NETWORK_UNAVAILABLE, e.javaClass.simpleName))
    } catch (e: Throwable) {
        com.couriertrack.common.result.AppResult.Failure(AppError(ErrorCode.UNKNOWN, e.javaClass.simpleName))
    }
}

/** Shared parsing helpers for JsonElement responses. */
internal fun JsonElement?.jsonObjectOrNull() = this?.takeIf { it.isJsonObject }?.asJsonObject
