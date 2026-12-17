package com.couriertrack.domain.device

/**
 * Stable per-install device identifier. Used for zero-touch auto-linking: the backend maps
 * this id to the courier it links the device to, so no App ID or password is ever required.
 */
interface DeviceIdProvider {
    suspend fun deviceId(): String
}