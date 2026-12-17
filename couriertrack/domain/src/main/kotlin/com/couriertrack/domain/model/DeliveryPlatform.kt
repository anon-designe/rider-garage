package com.couriertrack.domain.model

/**
 * Delivery platform the courier selects manually for a session.
 * This is NOT auto-detected from other applications.
 * [apiValue] is the value sent to the provisional backend contract.
 */
enum class DeliveryPlatform(val apiValue: String) {
    WOLT("WOLT"),
    EFOOD("EFOOD"),
    OTHER("OTHER");

    companion object {
        /** Tolerant parsing for backend values such as "eFood", "efood" or "wolt". */
        fun fromApiValue(value: String?): DeliveryPlatform? {
            val normalized = value?.trim()?.uppercase() ?: return null
            return entries.firstOrNull { it.apiValue == normalized }
        }
    }
}
