package com.couriertrack.database.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.couriertrack.database.entity.CachedSessionEntity
import com.couriertrack.database.entity.PendingLocationEntity
import kotlinx.coroutines.flow.Flow

@Dao
interface PendingLocationDao {

    @Insert
    suspend fun insert(entity: PendingLocationEntity): Long

    @Query("SELECT * FROM pending_locations WHERE rejected = 0 ORDER BY id ASC LIMIT :limit")
    suspend fun pendingBatch(limit: Int): List<PendingLocationEntity>

    @Query("UPDATE pending_locations SET retryCount = :retryCount, lastAttemptAtMs = :attemptedAtMs WHERE id = :id")
    suspend fun markFailure(id: Long, retryCount: Int, attemptedAtMs: Long)

    @Query("UPDATE pending_locations SET rejected = 1, rejectionReason = :reason WHERE id = :id")
    suspend fun markRejected(id: Long, reason: String)

    @Query("DELETE FROM pending_locations WHERE id IN (:ids)")
    suspend fun deleteByIds(ids: List<Long>)

    @Query("SELECT COUNT(*) FROM pending_locations WHERE rejected = 0")
    fun observePendingCount(): Flow<Int>

    @Query("SELECT COUNT(*) FROM pending_locations WHERE rejected = 1")
    suspend fun rejectedCount(): Int

    @Query("DELETE FROM pending_locations")
    suspend fun clear()
}

@Dao
interface SessionDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(items: List<CachedSessionEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(item: CachedSessionEntity)

    @Query("SELECT * FROM cached_sessions ORDER BY startedAtMs DESC LIMIT :limit OFFSET :offset")
    suspend fun page(offset: Int, limit: Int): List<CachedSessionEntity>

    @Query("SELECT * FROM cached_sessions ORDER BY startedAtMs DESC")
    fun observeAll(): Flow<List<CachedSessionEntity>>

    @Query("SELECT COUNT(*) FROM cached_sessions")
    suspend fun count(): Int

    @Query("SELECT * FROM cached_sessions WHERE syncStatus != 'SYNCED' ORDER BY startedAtMs DESC")
    suspend fun nonSynced(): List<CachedSessionEntity>

    @Query("DELETE FROM cached_sessions")
    suspend fun clear()
}
