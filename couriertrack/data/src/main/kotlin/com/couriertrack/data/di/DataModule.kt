package com.couriertrack.data.di

import com.couriertrack.common.time.SystemTimeProvider
import com.couriertrack.common.time.TimeProvider
import com.couriertrack.data.remote.RetrofitTrackingRemoteDataSource
import com.couriertrack.data.remote.TrackingRemoteDataSource
import com.couriertrack.data.repository.TrackingLocalDataCleaner
import com.couriertrack.data.repository.TrackingRepositoryImpl
import com.couriertrack.data.runtime.TrackingRuntimeStateHolder
import com.couriertrack.data.store.ActiveSessionStore
import com.couriertrack.data.store.DataStoreActiveSessionStore
import com.couriertrack.data.store.DataStoreDeviceIdProvider
import com.couriertrack.domain.device.DeviceIdProvider
import com.couriertrack.data.store.PendingLocationStore
import com.couriertrack.data.store.RoomPendingLocationStore
import com.couriertrack.data.store.RoomSessionCache
import com.couriertrack.data.store.SessionCache
import com.couriertrack.domain.repository.TrackingRepository
import com.couriertrack.domain.repository.TrackingRuntimeStateStore
import com.couriertrack.domain.repository.TrackingStateRecorder
import com.couriertrack.domain.repository.UserDataCleaner
import dagger.Binds
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
abstract class DataModule {

    @Binds
    abstract fun bindTrackingRepository(impl: TrackingRepositoryImpl): TrackingRepository

    @Binds
    abstract fun bindRuntimeStateStore(impl: TrackingRuntimeStateHolder): TrackingRuntimeStateStore

    @Binds
    abstract fun bindRuntimeStateRecorder(impl: TrackingRuntimeStateHolder): TrackingStateRecorder

    @Binds
    abstract fun bindPendingLocationStore(impl: RoomPendingLocationStore): PendingLocationStore

    @Binds
    abstract fun bindActiveSessionStore(impl: DataStoreActiveSessionStore): ActiveSessionStore

    @Binds
    abstract fun bindSessionCache(impl: RoomSessionCache): SessionCache

    @Binds
    abstract fun bindRemoteDataSource(impl: RetrofitTrackingRemoteDataSource): TrackingRemoteDataSource

    @Binds
    abstract fun bindDeviceIdProvider(impl: DataStoreDeviceIdProvider): DeviceIdProvider

    @Binds
    abstract fun bindUserDataCleaner(impl: TrackingLocalDataCleaner): UserDataCleaner

    companion object {
        @Provides
        @Singleton
        fun provideTimeProvider(): TimeProvider = SystemTimeProvider
    }
}
