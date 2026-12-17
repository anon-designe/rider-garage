package com.couriertrack.tracking.di

import com.couriertrack.domain.repository.AutoTrackingController
import com.couriertrack.domain.repository.SyncScheduler
import com.couriertrack.domain.repository.TrackingServiceLauncher
import com.couriertrack.tracking.auto.AutoTrackingManager
import com.couriertrack.tracking.service.TrackingServiceLauncherImpl
import com.couriertrack.tracking.sync.WorkManagerSyncScheduler
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
abstract class TrackingModule {

    @Binds
    abstract fun bindTrackingServiceLauncher(impl: TrackingServiceLauncherImpl): TrackingServiceLauncher

    @Binds
    @Singleton
    abstract fun bindAutoTrackingController(impl: AutoTrackingManager): AutoTrackingController

    @Binds
    abstract fun bindSyncScheduler(impl: WorkManagerSyncScheduler): SyncScheduler
}
