package com.couriertrack.tracking.service

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import com.couriertrack.domain.repository.TrackingServiceLauncher
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class TrackingServiceLauncherImpl @Inject constructor(
    @ApplicationContext private val context: Context,
) : TrackingServiceLauncher {

    override fun start(): Boolean {
        return try {
            val intent = Intent(context, LocationTrackingService::class.java)
                .setAction(LocationTrackingService.ACTION_START)
            ContextCompat.startForegroundService(context, intent)
            true
        } catch (e: Exception) {
            // e.g. ForegroundServiceStartNotAllowedException on Android 12+
            false
        }
    }

    override fun stop() {
        runCatching {
            context.stopService(Intent(context, LocationTrackingService::class.java))
        }
    }
}
