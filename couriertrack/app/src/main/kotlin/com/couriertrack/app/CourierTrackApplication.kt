package com.couriertrack.app

import android.app.Application
import androidx.hilt.work.HiltWorkerFactory
import androidx.work.Configuration
import com.couriertrack.domain.repository.SyncScheduler
import com.couriertrack.domain.repository.TrackingRepository
import dagger.hilt.android.HiltAndroidApp
import javax.inject.Inject
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

@HiltAndroidApp
class CourierTrackApplication : Application(), Configuration.Provider {

    @Inject
    lateinit var workerFactory: HiltWorkerFactory

    @Inject
    lateinit var syncScheduler: SyncScheduler

    @Inject
    lateinit var trackingRepository: TrackingRepository

    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override val workManagerConfiguration: Configuration
        get() = Configuration.Builder()
            .setWorkerFactory(workerFactory)
            .build()

    override fun onCreate() {
        super.onCreate()
        // If the process was restarted while a session / queued points / pending end exist,
        // make sure WorkManager picks them up without waiting for the next user interaction.
        appScope.launch {
            runCatching {
                val snapshot = trackingRepository.observeSnapshot().first()
                val session = snapshot.session
                if (session != null) {
                    syncScheduler.ensurePeriodicSync()
                    if (snapshot.queuedLocations > 0 || session.isEndPending) {
                        syncScheduler.scheduleImmediateSync()
                    }
                }
            }
        }
    }
}
