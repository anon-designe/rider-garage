package com.couriertrack.tracking.sync

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.couriertrack.common.result.AppResult
import com.couriertrack.common.sync.SyncPolicy
import com.couriertrack.domain.repository.TrackingRepository
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject

/**
 * Background synchronization worker:
 * 1. flushes queued GPS locations in chronological order,
 * 2. confirms a pending session end if the courier ended while offline.
 *
 * Retryable failures schedule a retry (repository) and the dedicated retry worker returns
 * Result.retry() so WorkManager applies its own exponential backoff as well.
 */
@HiltWorker
class SyncWorker @AssistedInject constructor(
    @Assisted appContext: Context,
    @Assisted params: WorkerParameters,
    private val trackingRepository: TrackingRepository,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val result = runCatching { trackingRepository.syncPendingNow() }
            .getOrElse { AppResult.Failure(com.couriertrack.common.result.AppError(com.couriertrack.common.result.ErrorCode.UNKNOWN)) }
        return when (result) {
            is AppResult.Success -> Result.success()
            is AppResult.Failure -> {
                val retryable = SyncPolicy.isRetryable(result.error.code)
                if (retryable && tags.contains(TAG_RETRY)) Result.retry() else Result.success()
            }
        }
    }

    companion object {
        const val TAG_RETRY = "couriertrack_retry"
    }
}
