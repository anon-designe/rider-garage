package com.couriertrack.common.validation

enum class ValidationReason {
    EMPTY_IDENTIFIER,
    INVALID_EMAIL_OR_PHONE,
    EMPTY_PASSWORD,
    PASSWORD_TOO_SHORT,
    INVALID_INTERVAL,
    INVALID_ACCURACY_THRESHOLD,
    EMPTY_APP_ID,
    INVALID_APP_ID,
}

sealed interface ValidationResult {
    data object Valid : ValidationResult
    data class Invalid(val reason: ValidationReason) : ValidationResult
}

object InputValidator {
    private val emailRegex = Regex("^[A-Za-z0-9+_.-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$")
    private val phoneRegex = Regex("^\\+?[0-9\\s\\-()]{7,20}$")
    private val appIdRegex = Regex("^[A-Za-z0-9._-]{2,40}$")

    /** Wolt/eFood App ID shown on the driver profile (e.g. "9874562"). */
    fun validateAppId(value: String): ValidationResult {
        val trimmed = value.trim()
        if (trimmed.isEmpty()) return ValidationResult.Invalid(ValidationReason.EMPTY_APP_ID)
        if (!appIdRegex.matches(trimmed)) return ValidationResult.Invalid(ValidationReason.INVALID_APP_ID)
        return ValidationResult.Valid
    }

    fun validateIdentifier(value: String): ValidationResult {
        val trimmed = value.trim()
        if (trimmed.isEmpty()) return ValidationResult.Invalid(ValidationReason.EMPTY_IDENTIFIER)
        if (!emailRegex.matches(trimmed) && !phoneRegex.matches(trimmed)) {
            return ValidationResult.Invalid(ValidationReason.INVALID_EMAIL_OR_PHONE)
        }
        return ValidationResult.Valid
    }

    fun validatePassword(value: String): ValidationResult {
        if (value.isEmpty()) return ValidationResult.Invalid(ValidationReason.EMPTY_PASSWORD)
        if (value.length < 6) return ValidationResult.Invalid(ValidationReason.PASSWORD_TOO_SHORT)
        return ValidationResult.Valid
    }

    fun validateIntervalSeconds(value: Int): ValidationResult =
        if (value in 5..60) ValidationResult.Valid else ValidationResult.Invalid(ValidationReason.INVALID_INTERVAL)

    fun validateAccuracyThreshold(value: Int): ValidationResult =
        if (value in 10..500) ValidationResult.Valid else ValidationResult.Invalid(ValidationReason.INVALID_ACCURACY_THRESHOLD)
}
