package com.couriertrack.database.di

import android.content.Context
import androidx.room.Room
import com.couriertrack.database.CourierTrackDatabase
import com.couriertrack.database.dao.PendingLocationDao
import com.couriertrack.database.dao.SessionDao
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object DatabaseModule {

    @Provides
    @Singleton
    fun provideDatabase(@ApplicationContext context: Context): CourierTrackDatabase =
        Room.databaseBuilder(context, CourierTrackDatabase::class.java, CourierTrackDatabase.DATABASE_NAME)
            .build()

    @Provides
    fun providePendingLocationDao(db: CourierTrackDatabase): PendingLocationDao = db.pendingLocationDao()

    @Provides
    fun provideSessionDao(db: CourierTrackDatabase): SessionDao = db.sessionDao()
}
