package com.couriertrack.tracking.auto

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import com.couriertrack.domain.model.AutoTrackingStatus
import com.couriertrack.domain.repository.AutoTrackingController
import com.couriertrack.tracking.service.AutoTrackingService
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

@Singleton
class AutoTrackingManager @Inject constructor(
    @ApplicationContext private val context: Context,
) : AutoTrackingController {

    private val _status = MutableStateFlow(AutoTrackingStatus())
    override val status: StateFlow<AutoTrackingStatus> = _status.asStateFlow()

    override fun startStandby(): Boolean = try {
        val intent = Intent(context, AutoTrackingService::class.java)
            .setAction(AutoTrackingService.ACTION_ENSURE)
        ContextCompat.startForegroundService(context, intent)
        true
    } catch (e: Exception) {
        // e.g. ForegroundServiceStartNotAllowedException when not called from a visible UI.
        false
    }

    override fun stopStandby() {
        runCatching { context.stopService(Intent(context, AutoTrackingService::class.java)) }
    }

    /** Called by [AutoTrackingService] (same module) to publish runtime status. */
    internal fun update(transform: (AutoTrackingStatus) -> AutoTrackingStatus) {
        _status.update(transform)
    }

    internal fun resetForStopped() {
        _status.update {
            it.copy(
                serviceRunning = false,
                workActive = false,
                activePlatform = null,
                signalSource = com.couriertrack.domain.model.WorkSignalSource.NONE,
                idleEndsAtMs = null,
            )
        }
    }
}
