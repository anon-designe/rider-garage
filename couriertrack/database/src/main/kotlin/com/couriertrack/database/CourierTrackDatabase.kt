package com.couriertrack.database

import androidx.room.Database
import androidx.room.RoomDatabase
import com.couriertrack.database.dao.PendingLocationDao
import com.couriertrack.database.dao.SessionDao
import com.couriertrack.database.entity.CachedSessionEntity
import com.couriertrack.database.entity.PendingLocationEntity

@Database(
    entities = [PendingLocationEntity::class, CachedSessionEntity::class],
    version = 1,
    exportSchema = true,
)
abstract class CourierTrackDatabase : RoomDatabase() {
    abstract fun pendingLocationDao(): PendingLocationDao
    abstract fun sessionDao(): SessionDao

    companion object {
        const val DATABASE_NAME = "couriertrack.db"
    }
}
