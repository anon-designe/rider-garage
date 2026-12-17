package com.couriertrack.tracking.sync

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.couriertrack.domain.repository.SyncScheduler
import dagger.hilt.android.qualifiers.ApplicationContext
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class WorkManagerSyncScheduler @Inject constructor(
    @ApplicationContext private val context: Context,
) : SyncScheduler {

    private val networkConstraints = Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED)
        .build()

    override fun scheduleImmediateSync() {
        val request = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(networkConstraints)
            .build()
        runCatching {
            WorkManager.getInstance(context).enqueueUniqueWork(
                WORK_IMMEDIATE,
                ExistingWorkPolicy.KEEP,
                request,
            )
        }
    }

    override fun scheduleRetry() {
        val request = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(networkConstraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, MIN_BACKOFF_SECONDS, TimeUnit.SECONDS)
            .addTag(SyncWorker.TAG_RETRY)
            .build()
        runCatching {
            WorkManager.getInstance(context).enqueueUniqueWork(
                WORK_RETRY,
                ExistingWorkPolicy.KEEP,
                request,
            )
        }
    }

    override fun ensurePeriodicSync() {
        val request = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
            .setConstraints(networkConstraints)
            .build()
        runCatching {
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                WORK_PERIODIC,
                ExistingPeriodicWorkPolicy.KEEP,
                request,
            )
        }
    }

    private companion object {
        const val WORK_IMMEDIATE = "couriertrack_sync_immediate"
        const val WORK_RETRY = "couriertrack_sync_retry"
        const val WORK_PERIODIC = "couriertrack_sync_periodic"
        const val MIN_BACKOFF_SECONDS = 10L
    }
}
