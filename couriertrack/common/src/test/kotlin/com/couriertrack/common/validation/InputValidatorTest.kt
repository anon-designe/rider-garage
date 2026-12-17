package com.couriertrack.common.validation

import org.junit.Assert.assertEquals
import org.junit.Test

class InputValidatorTest {

    @Test
    fun `valid email and phone pass`() {
        assertEquals(ValidationResult.Valid, InputValidator.validateIdentifier("courier@example.com"))
        assertEquals(ValidationResult.Valid, InputValidator.validateIdentifier("+30 690 123 4567"))
        assertEquals(ValidationResult.Valid, InputValidator.validateIdentifier("  user.name+tag@sub.domain.gr  "))
    }

    @Test
    fun `blank identifier is rejected with empty reason`() {
        assertEquals(
            ValidationResult.Invalid(ValidationReason.EMPTY_IDENTIFIER),
            InputValidator.validateIdentifier("   "),
        )
    }

    @Test
    fun `invalid identifier is rejected`() {
        assertEquals(
            ValidationResult.Invalid(ValidationReason.INVALID_EMAIL_OR_PHONE),
            InputValidator.validateIdentifier("not-an-email"),
        )
        assertEquals(
            ValidationResult.Invalid(ValidationReason.INVALID_EMAIL_OR_PHONE),
            InputValidator.validateIdentifier("12345"),
        )
        assertEquals(
            ValidationResult.Invalid(ValidationReason.INVALID_EMAIL_OR_PHONE),
            InputValidator.validateIdentifier("user@domain"),
        )
    }

    @Test
    fun `password rules`() {
        assertEquals(ValidationResult.Invalid(ValidationReason.EMPTY_PASSWORD), InputValidator.validatePassword(""))
        assertEquals(ValidationResult.Invalid(ValidationReason.PASSWORD_TOO_SHORT), InputValidator.validatePassword("12345"))
        assertEquals(ValidationResult.Valid, InputValidator.validatePassword("123456"))
    }

    @Test
    fun `interval bounds are inclusive`() {
        assertEquals(ValidationResult.Invalid(ValidationReason.INVALID_INTERVAL), InputValidator.validateIntervalSeconds(4))
        assertEquals(ValidationResult.Valid, InputValidator.validateIntervalSeconds(5))
        assertEquals(ValidationResult.Valid, InputValidator.validateIntervalSeconds(60))
        assertEquals(ValidationResult.Invalid(ValidationReason.INVALID_INTERVAL), InputValidator.validateIntervalSeconds(61))
    }

    @Test
    fun `accuracy threshold bounds are inclusive`() {
        assertEquals(ValidationResult.Invalid(ValidationReason.INVALID_ACCURACY_THRESHOLD), InputValidator.validateAccuracyThreshold(9))
        assertEquals(ValidationResult.Valid, InputValidator.validateAccuracyThreshold(10))
        assertEquals(ValidationResult.Valid, InputValidator.validateAccuracyThreshold(500))
        assertEquals(ValidationResult.Invalid(ValidationReason.INVALID_ACCURACY_THRESHOLD), InputValidator.validateAccuracyThreshold(501))
    }

    @Test
    fun `app id accepts 2 to 40 safe characters`() {
        assertEquals(ValidationResult.Invalid(ValidationReason.EMPTY_APP_ID), InputValidator.validateAppId("   "))
        assertEquals(ValidationResult.Valid, InputValidator.validateAppId("9874562"))
        assertEquals(ValidationResult.Valid, InputValidator.validateAppId("  ab  "))
        assertEquals(ValidationResult.Valid, InputValidator.validateAppId("App_id-1.x"))
        assertEquals(ValidationResult.Invalid(ValidationReason.INVALID_APP_ID), InputValidator.validateAppId("a"))
        assertEquals(ValidationResult.Invalid(ValidationReason.INVALID_APP_ID), InputValidator.validateAppId("has space"))
        assertEquals(ValidationResult.Invalid(ValidationReason.INVALID_APP_ID), InputValidator.validateAppId("mail@example.com"))
        assertEquals(ValidationResult.Invalid(ValidationReason.INVALID_APP_ID), InputValidator.validateAppId("a".repeat(41)))
    }
}
