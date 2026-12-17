package com.couriertrack.domain.model

data class CourierProfile(
    val id: String,
    val name: String,
    val email: String? = null,
    val phone: String? = null,
    val vehicle: String? = null,
    /** Wolt/eFood App ID from the Rider Garage driver profile; non-null enables auto-tracking. */
    val appId: String? = null,
) {
    val isAutoModeEligible: Boolean get() = !appId.isNullOrBlank()
}

data class ActiveSession(
    val sessionId: String,
    val platform: DeliveryPlatform,
    val courierId: String,
    val startedAtMs: Long,
    /** Non-null once the courier requested the end; collection must stop immediately. */
    val endRequestedAtMs: Long? = null,
    val distanceMeters: Double = 0.0,
    val lastQueuedLatitude: Double? = null,
    val lastQueuedLongitude: Double? = null,
    val lastQueuedAtMs: Long? = null,
) {
    val isEndPending: Boolean get() = endRequestedAtMs != null
}

enum class SessionSyncStatus {
    /** End confirmed by the backend. */
    SYNCED,
    /** End requested locally, waiting for backend confirmation. */
    PENDING_SYNC,
    /** Record exists only on this device. */
    LOCAL_ONLY,
}

data class TrackingSession(
    val sessionId: String,
    val platform: DeliveryPlatform,
    val startedAtMs: Long,
    val endedAtMs: Long? = null,
    val durationMs: Long? = null,
    val distanceMeters: Double? = null,
    val syncStatus: SessionSyncStatus = SessionSyncStatus.SYNCED,
    val courierId: String? = null,
)

data class SessionPage(
    val items: List<TrackingSession>,
    val page: Int,
    val pageSize: Int,
    val hasMore: Boolean,
    val fromCache: Boolean = false,
    val warning: com.couriertrack.common.result.ErrorCode? = null,
)

data class TodaySummary(
    val completedSessions: Int,
    val totalDurationMs: Long,
    val totalDistanceMeters: Double,
)

enum class GpsSignalStatus {
    UNKNOWN,
    GOOD,
    FAIR,
    POOR,
    INSUFFICIENT,
    LOST,
}

data class GeoFix(
    val latitude: Double,
    val longitude: Double,
    val accuracyMeters: Float,
    val speedMps: Float? = null,
    val bearingDeg: Float? = null,
    val altitudeMeters: Double? = null,
    val timestampMs: Long = 0L,
)

/** Runtime state owned by the location service / repository (not persisted). */
data class TrackingRuntimeState(
    val serviceRunning: Boolean = false,
    val gpsEnabled: Boolean = true,
    val lastFix: GeoFix? = null,
    val gpsStatus: GpsSignalStatus = GpsSignalStatus.UNKNOWN,
    val currentAccuracyMeters: Float? = null,
    val lastError: com.couriertrack.common.result.ErrorCode? = null,
)

data class TrackingSnapshot(
    val session: ActiveSession? = null,
    val queuedLocations: Int = 0,
    val runtime: TrackingRuntimeState = TrackingRuntimeState(),
    val lastSyncedAtMs: Long? = null,
) {
    val isTrackingActive: Boolean get() = session != null && session.endRequestedAtMs == null
    val isEndPending: Boolean get() = session?.endRequestedAtMs != null
}

enum class LocationAcceptance {
    /** Validated, stored in the offline queue and (if possible) transmitted. */
    QUEUED,
    /** Too close to the last transmitted point; intentionally not sent. */
    DUPLICATE_SKIPPED,
}

enum class ThemeMode { SYSTEM, LIGHT, DARK }

enum class AppLanguage(val tag: String?) {
    SYSTEM(null),
    ENGLISH("en"),
    ARABIC("ar"),
}

data class AppSettings(
    val language: AppLanguage = AppLanguage.SYSTEM,
    val theme: ThemeMode = ThemeMode.SYSTEM,
    val intervalSeconds: Int = 5,
    val minAccuracyMeters: Int = 100,
    /** Auto-tracking applies only to profiles linked with an App ID. */
    val autoTrackingEnabled: Boolean = true,
)
