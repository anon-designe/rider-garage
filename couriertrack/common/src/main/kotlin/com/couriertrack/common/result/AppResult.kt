package com.couriertrack.common.result

/**
 * Localized UI maps [ErrorCode] to a human readable Arabic/English message.
 * [detail] is intended for diagnostics only and is never a raw server secret.
 */
enum class ErrorCode {
    INVALID_CREDENTIALS,
    VALIDATION,
    UNAUTHORIZED,
    TOKEN_EXPIRED,
    NETWORK_UNAVAILABLE,
    BACKEND_UNAVAILABLE,
    SERVER_ERROR,
    SESSION_ALREADY_ACTIVE,
    SESSION_EXPIRED,
    LOGIN_REQUIRED,
    LOCATION_PERMISSION_DENIED,
    APPROXIMATE_LOCATION_ONLY,
    GPS_DISABLED,
    INSUFFICIENT_ACCURACY,
    INVALID_LOCATION,
    FOREGROUND_SERVICE_START_FAILED,
    LOCATION_TRANSMISSION_FAILED,
    NO_ACTIVE_SESSION,
    DRIVER_NOT_FOUND,
    UNKNOWN,
}

data class AppError(
    val code: ErrorCode,
    val detail: String? = null,
    val httpStatus: Int? = null,
)

sealed interface AppResult<out T> {
    data class Success<T>(val data: T) : AppResult<T>
    data class Failure(val error: AppError) : AppResult<Nothing>
}

fun <T> AppResult<T>.getOrNull(): T? = (this as? AppResult.Success)?.data

fun <T> AppResult<T>.errorOrNull(): AppError? = (this as? AppResult.Failure)?.error

inline fun <T, R> AppResult<T>.map(transform: (T) -> R): AppResult<R> = when (this) {
    is AppResult.Success -> AppResult.Success(transform(data))
    is AppResult.Failure -> this
}

inline fun <T> AppResult<T>.onSuccess(action: (T) -> Unit): AppResult<T> {
    if (this is AppResult.Success) action(data)
    return this
}

inline fun <T> AppResult<T>.onFailure(action: (AppError) -> Unit): AppResult<T> {
    if (this is AppResult.Failure) action(error)
    return this
}

fun AppError.toFailure(): AppResult.Failure = AppResult.Failure(this)
