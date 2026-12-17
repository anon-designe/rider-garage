package com.couriertrack.network.dto

import com.google.gson.annotations.SerializedName

/**
 * PROVISIONAL DTOs based on the assumed backend contract.
 * `@SerializedName` alternates let us tolerate common naming variants until the
 * production contract is confirmed. Request DTOs always serialize the contract names.
 */

data class LoginRequestDto(
    @SerializedName("email") val email: String? = null,
    @SerializedName("phone") val phone: String? = null,
    @SerializedName("password") val password: String,
)

data class RefreshRequestDto(
    @SerializedName("refresh_token") val refreshToken: String,
)

/** App ID pairing: links the device to a Rider Garage driver without email/password. */
data class PairRequestDto(
    @SerializedName("app_id") val appId: String,
    @SerializedName("device_id") val deviceId: String? = null,
)

/** Zero-touch linking: the device identifies itself with its stable device id (no App ID/password). */
data class AutoLinkRequestDto(
    @SerializedName("device_id") val deviceId: String,
)

data class CourierDto(
    @SerializedName(value = "id", alternate = ["courier_id", "courierId"]) val id: String? = null,
    @SerializedName("name") val name: String? = null,
    @SerializedName("email") val email: String? = null,
    @SerializedName("phone") val phone: String? = null,
    @SerializedName("vehicle") val vehicle: String? = null,
    @SerializedName("vehicle_type") val vehicleType: String? = null,
    @SerializedName(value = "app_id", alternate = ["appId"]) val appId: String? = null,
)

data class LoginResponseDto(
    @SerializedName(value = "access_token", alternate = ["token", "accessToken"]) val accessToken: String? = null,
    @SerializedName(value = "refresh_token", alternate = ["refreshToken"]) val refreshToken: String? = null,
    @SerializedName(value = "expires_in", alternate = ["expiresIn"]) val expiresInSeconds: Long? = null,
    @SerializedName("expires_at") val expiresAt: String? = null,
    @SerializedName(value = "courier_id", alternate = ["courierId"]) val courierId: String? = null,
    @SerializedName("name") val name: String? = null,
    @SerializedName("email") val email: String? = null,
    @SerializedName("phone") val phone: String? = null,
    @SerializedName("vehicle") val vehicle: String? = null,
    @SerializedName(value = "app_id", alternate = ["appId"]) val appId: String? = null,
    @SerializedName("courier") val courier: CourierDto? = null,
    @SerializedName("data") val data: LoginResponseDto? = null,
    @SerializedName("success") val success: Boolean? = null,
    @SerializedName(value = "message", alternate = ["error", "detail"]) val message: String? = null,
)

/** Parsed, UI-agnostic login payload. */
data class LoginPayload(
    val accessToken: String,
    val refreshToken: String?,
    val expiresInSeconds: Long?,
    val expiresAtIso: String?,
    val courierId: String?,
    val name: String?,
    val email: String?,
    val phone: String?,
    val vehicle: String?,
    val appId: String?,
)

data class StartSessionRequestDto(
    @SerializedName("platform") val platform: String,
    @SerializedName("device_id") val deviceId: String,
)

data class EndSessionRequestDto(
    @SerializedName("session_id") val sessionId: String,
)

/** Exact contract field names for GPS transmission. Null optional fields are omitted by Gson. */
data class LocationRequestDto(
    @SerializedName("courier_id") val courierId: String,
    @SerializedName("session_id") val sessionId: String,
    @SerializedName("platform") val platform: String,
    @SerializedName("latitude") val latitude: Double,
    @SerializedName("longitude") val longitude: Double,
    @SerializedName("accuracy") val accuracy: Double,
    @SerializedName("speed") val speed: Double? = null,
    @SerializedName("bearing") val bearing: Double? = null,
    @SerializedName("altitude") val altitude: Double? = null,
    @SerializedName("timestamp") val timestamp: String,
)
