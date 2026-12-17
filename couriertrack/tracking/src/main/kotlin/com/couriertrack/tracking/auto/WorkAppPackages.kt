package com.couriertrack.tracking.auto

import com.couriertrack.domain.model.DeliveryPlatform

/**
 * Work apps monitored by auto-tracking. Package names are the public Play Store ids of the
 * Wolt Courier Partner and eFood Rider (driver) apps. If a regional build uses a different
 * package id, update this list (and the documentation) accordingly.
 */
object WorkAppPackages {
    const val WOLT_COURIER = "com.wolt.courierapp"
    const val EFOOD_RIDER = "com.logistics.rider.efood"

    /** All monitored package names, used to build UsageStats queries and doc/tests. */
    val all: List<String> = listOf(WOLT_COURIER, EFOOD_RIDER)

    fun platformOf(packageName: String?): DeliveryPlatform? = when (packageName) {
        WOLT_COURIER -> DeliveryPlatform.WOLT
        EFOOD_RIDER -> DeliveryPlatform.EFOOD
        else -> null
    }
}
