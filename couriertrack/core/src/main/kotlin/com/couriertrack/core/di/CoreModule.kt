package com.couriertrack.core.di

import com.couriertrack.core.connectivity.ConnectivityObserverImpl
import com.couriertrack.core.preferences.AppPreferencesRepository
import com.couriertrack.domain.repository.ConnectivityObserver
import com.couriertrack.domain.repository.SettingsRepository
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent

@Module
@InstallIn(SingletonComponent::class)
abstract class CoreModule {

    @Binds
    abstract fun bindSettingsRepository(impl: AppPreferencesRepository): SettingsRepository

    @Binds
    abstract fun bindConnectivityObserver(impl: ConnectivityObserverImpl): ConnectivityObserver
}
