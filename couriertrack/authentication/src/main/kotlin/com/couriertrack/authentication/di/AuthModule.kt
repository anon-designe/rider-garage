package com.couriertrack.authentication.di

import com.couriertrack.authentication.AuthRepositoryImpl
import com.couriertrack.authentication.AuthTokenRefresher
import com.couriertrack.authentication.storage.SecureTokenStore
import com.couriertrack.domain.repository.AuthRepository
import com.couriertrack.network.TokenProvider
import com.couriertrack.network.TokenRefresher
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
abstract class AuthModule {

    @Binds
    @Singleton
    abstract fun bindAuthRepository(impl: AuthRepositoryImpl): AuthRepository

    @Binds
    @Singleton
    abstract fun bindTokenProvider(impl: SecureTokenStore): TokenProvider

    @Binds
    @Singleton
    abstract fun bindTokenRefresher(impl: AuthTokenRefresher): TokenRefresher
}
