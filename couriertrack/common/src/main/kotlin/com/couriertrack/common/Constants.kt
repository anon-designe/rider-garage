package com.couriertrack.common

object TrackingConstants {
    const val DEFAULT_INTERVAL_SECONDS = 5
    const val MIN_INTERVAL_SECONDS = 5
    const val MAX_INTERVAL_SECONDS = 60
    const val DEFAULT_MIN_ACCURACY_METERS = 100
    const val DUPLICATE_DISTANCE_METERS = 1.5
    const val SYNC_BATCH_SIZE = 50
    const val MAX_RETRY_DELAY_MS = 15 * 60 * 1000L
    const val BASE_RETRY_DELAY_MS = 5 * 1000L
    const val NOTIFICATION_CHANNEL_ID = "couriertrack_tracking"
    const val NOTIFICATION_ID = 4201
    const val SERVICE_ACTION_START = "com.couriertrack.tracking.action.START"
    const val SERVICE_ACTION_STOP = "com.couriertrack.tracking.action.STOP"
    const val SYNC_WORK_NAME = "couriertrack_sync_worker"
    const val SESSION_PAGE_SIZE = 20
}
