package com.couriertrack.tracking.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.couriertrack.domain.repository.AuthRepository
import com.couriertrack.domain.repository.AutoTrackingController
import com.couriertrack.domain.repository.SettingsRepository
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Re-arms automatic tracking after a device reboot or app update when an App-ID linked profile
 * with auto-tracking enabled is still stored. The standby service itself re-checks eligibility
 * before doing anything, and Android 12+ requires starting a foreground service from an allowed
 * context (boot/package-replaced broadcasts are allowed for location services).
 */
@AndroidEntryPoint
class AutoTrackingBootReceiver : BroadcastReceiver() {

    @Inject lateinit var authRepository: AuthRepository
    @Inject lateinit var settingsRepository: SettingsRepository
    @Inject lateinit var autoTrackingController: AutoTrackingController

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) {
            return
        }
        val pendingResult = goAsync()
        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            try {
                val profile = authRepository.currentProfile()
                val settings = settingsRepository.current()
                if (profile?.isAutoModeEligible == true && settings.autoTrackingEnabled) {
                    autoTrackingController.startStandby()
                }
            } catch (_: Throwable) {
                // Ignore: the app re-arms the service when it is next opened.
            } finally {
                pendingResult.finish()
            }
        }
    }
}
