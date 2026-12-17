package com.couriertrack.presentation.util

import androidx.annotation.StringRes
import com.couriertrack.common.result.ErrorCode
import com.couriertrack.common.validation.ValidationReason
import com.couriertrack.presentation.R

@StringRes
fun ErrorCode.messageRes(): Int = when (this) {
    ErrorCode.INVALID_CREDENTIALS -> R.string.error_invalid_credentials
    ErrorCode.VALIDATION -> R.string.error_validation
    ErrorCode.UNAUTHORIZED -> R.string.error_unauthorized
    ErrorCode.TOKEN_EXPIRED -> R.string.error_token_expired
    ErrorCode.NETWORK_UNAVAILABLE -> R.string.error_network_unavailable
    ErrorCode.BACKEND_UNAVAILABLE -> R.string.error_backend_unavailable
    ErrorCode.SERVER_ERROR -> R.string.error_server
    ErrorCode.SESSION_ALREADY_ACTIVE -> R.string.error_session_already_active
    ErrorCode.SESSION_EXPIRED -> R.string.error_session_expired
    ErrorCode.LOGIN_REQUIRED -> R.string.error_login_required
    ErrorCode.LOCATION_PERMISSION_DENIED -> R.string.error_location_permission_denied
    ErrorCode.APPROXIMATE_LOCATION_ONLY -> R.string.error_approximate_location_only
    ErrorCode.GPS_DISABLED -> R.string.error_gps_disabled
    ErrorCode.INSUFFICIENT_ACCURACY -> R.string.error_insufficient_accuracy
    ErrorCode.INVALID_LOCATION -> R.string.error_invalid_location
    ErrorCode.FOREGROUND_SERVICE_START_FAILED -> R.string.error_foreground_service_start_failed
    ErrorCode.LOCATION_TRANSMISSION_FAILED -> R.string.error_location_transmission_failed
    ErrorCode.NO_ACTIVE_SESSION -> R.string.error_no_active_session
    ErrorCode.DRIVER_NOT_FOUND -> R.string.error_driver_not_found
    ErrorCode.UNKNOWN -> R.string.error_unknown
}

@StringRes
fun ValidationReason.messageRes(): Int = when (this) {
    ValidationReason.EMPTY_IDENTIFIER -> R.string.error_identifier_empty
    ValidationReason.INVALID_EMAIL_OR_PHONE -> R.string.error_identifier_invalid
    ValidationReason.EMPTY_PASSWORD -> R.string.error_password_empty
    ValidationReason.PASSWORD_TOO_SHORT -> R.string.error_password_short
    ValidationReason.INVALID_INTERVAL -> R.string.error_invalid_interval
    ValidationReason.INVALID_ACCURACY_THRESHOLD -> R.string.error_invalid_accuracy
    ValidationReason.EMPTY_APP_ID -> R.string.error_app_id_empty
    ValidationReason.INVALID_APP_ID -> R.string.error_app_id_invalid
}
