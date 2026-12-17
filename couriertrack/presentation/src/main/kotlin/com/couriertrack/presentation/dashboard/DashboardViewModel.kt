package com.couriertrack.presentation.dashboard

import androidx.annotation.StringRes
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.couriertrack.common.result.AppResult
import com.couriertrack.common.result.ErrorCode
import com.couriertrack.domain.model.AppSettings
import com.couriertrack.domain.model.AutoTrackingStatus
import com.couriertrack.domain.model.CourierProfile
import com.couriertrack.domain.model.DeliveryPlatform
import com.couriertrack.domain.model.TrackingRuntimeState
import com.couriertrack.domain.model.TrackingSession
import com.couriertrack.domain.model.TrackingSnapshot
import com.couriertrack.domain.model.TodaySummary
import com.couriertrack.domain.repository.AuthRepository
import com.couriertrack.domain.repository.AutoTrackingController
import com.couriertrack.domain.repository.ConnectivityObserver
import com.couriertrack.domain.repository.SettingsRepository
import com.couriertrack.domain.repository.TrackingRepository
import com.couriertrack.domain.repository.TrackingServiceLauncher
import com.couriertrack.presentation.R
import com.couriertrack.presentation.util.messageRes
import dagger.hilt.android.lifecycle.HiltViewModel
import java.time.LocalDate
import java.time.ZoneId
import javax.inject.Inject
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class DashboardUiState(
    val profile: CourierProfile? = null,
    val snapshot: TrackingSnapshot = TrackingSnapshot(),
    val isOnline: Boolean = true,
    val cachedSessions: List<TrackingSession> = emptyList(),
    val selectedPlatform: DeliveryPlatform = DeliveryPlatform.WOLT,
    val starting: Boolean = false,
    val ending: Boolean = false,
    val syncing: Boolean = false,
    val minAccuracyMeters: Int = 100,
    val todaySummary: TodaySummary = TodaySummary(0, 0L, 0.0),
    /** True for profiles linked with a Wolt/eFood App ID: tracking is automatic. */
    val autoMode: Boolean = false,
    val autoEnabled: Boolean = true,
    val autoStatus: AutoTrackingStatus = AutoTrackingStatus(),
)

sealed interface DashboardEvent {
    data object NavigateToActiveTracking : DashboardEvent
    data class ShowMessage(@StringRes val messageRes: Int) : DashboardEvent
}

@HiltViewModel
class DashboardViewModel @Inject constructor(
    private val trackingRepository: TrackingRepository,
    private val authRepository: AuthRepository,
    private val connectivityObserver: ConnectivityObserver,
    private val settingsRepository: SettingsRepository,
    private val serviceLauncher: TrackingServiceLauncher,
    private val autoTrackingController: AutoTrackingController,
) : ViewModel() {

    private val selectedPlatform = MutableStateFlow(DeliveryPlatform.WOLT)
    private val starting = MutableStateFlow(false)
    private val ending = MutableStateFlow(false)
    private val syncing = MutableStateFlow(false)

    private val _events = Channel<DashboardEvent>(Channel.BUFFERED)
    val events: Flow<DashboardEvent> = _events.receiveAsFlow()

    private data class Meta(
        val platform: DeliveryPlatform,
        val starting: Boolean,
        val ending: Boolean,
        val syncing: Boolean,
    )

    private data class TrackingView(
        val snapshot: TrackingSnapshot,
        val profile: CourierProfile?,
        val online: Boolean,
        val cached: List<TrackingSession>,
        val meta: Meta,
        val settings: AppSettings,
    )

    val uiState: StateFlow<DashboardUiState> = combine(
        combine(
            trackingRepository.observeSnapshot(),
            authRepository.observeProfile(),
            connectivityObserver.isOnline,
            trackingRepository.observeCachedSessions(),
            settingsRepository.settings,
        ) { snapshot, profile, online, cached, settings ->
            TrackingView(
                snapshot = snapshot,
                profile = profile,
                online = online,
                cached = cached,
                meta = Meta(DeliveryPlatform.WOLT, false, false, false),
                settings = settings,
            )
        },
        combine(selectedPlatform, starting, ending, syncing) { platform, isStarting, isEnding, isSyncing ->
            Meta(platform, isStarting, isEnding, isSyncing)
        },
        autoTrackingController.status,
    ) { view, meta, autoStatus ->
        val zone = ZoneId.systemDefault()
        val todayStart = LocalDate.now(zone).atStartOfDay(zone).toInstant().toEpochMilli()
        val todays = view.cached.filter { it.startedAtMs >= todayStart && it.endedAtMs != null }
        DashboardUiState(
            profile = view.profile,
            snapshot = view.snapshot,
            isOnline = view.online,
            cachedSessions = view.cached,
            selectedPlatform = meta.platform,
            starting = meta.starting,
            ending = meta.ending,
            syncing = meta.syncing,
            minAccuracyMeters = view.settings.minAccuracyMeters,
            todaySummary = TodaySummary(
                completedSessions = todays.size,
                totalDurationMs = todays.sumOf { it.durationMs ?: 0L },
                totalDistanceMeters = todays.sumOf { it.distanceMeters ?: 0.0 },
            ),
            autoMode = view.profile?.isAutoModeEligible == true,
            autoEnabled = view.settings.autoTrackingEnabled,
            autoStatus = autoStatus,
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), DashboardUiState())

    fun selectPlatform(platform: DeliveryPlatform) {
        selectedPlatform.value = platform
    }

    /** Re-arms the standby auto-tracking service (e.g. after returning from system settings). */
    fun rearmAutoTracking() {
        val started = autoTrackingController.startStandby()
        viewModelScope.launch {
            _events.send(
                DashboardEvent.ShowMessage(
                    if (started) R.string.auto_rearm_requested else R.string.error_foreground_service_start_failed,
                ),
            )
        }
    }

    fun startSession() {
        if (starting.value) return
        starting.value = true
        viewModelScope.launch {
            try {
                when (val result = trackingRepository.startSession(selectedPlatform.value)) {
                    is AppResult.Success -> {
                        if (serviceLauncher.start()) {
                            _events.send(DashboardEvent.NavigateToActiveTracking)
                        } else {
                            // Do not leave a server session active if Android refused the foreground service.
                            runCatching { trackingRepository.endSession() }
                            _events.send(
                                DashboardEvent.ShowMessage(ErrorCode.FOREGROUND_SERVICE_START_FAILED.messageRes()),
                            )
                        }
                    }

                    is AppResult.Failure -> _events.send(
                        DashboardEvent.ShowMessage(result.error.code.messageRes()),
                    )
                }
            } finally {
                starting.value = false
            }
        }
    }

    fun endSession() {
        if (ending.value) return
        ending.value = true
        viewModelScope.launch {
            try {
                serviceLauncher.stop()
                val result = trackingRepository.endSession()
                val messageRes = if (result is AppResult.Success) {
                    R.string.session_ended_message
                } else {
                    R.string.session_end_pending_message
                }
                _events.send(DashboardEvent.ShowMessage(messageRes))
            } finally {
                ending.value = false
            }
        }
    }

    fun resumeTracking() {
        viewModelScope.launch {
            if (serviceLauncher.start()) {
                _events.send(DashboardEvent.ShowMessage(R.string.tracking_resuming_message))
            } else {
                _events.send(DashboardEvent.ShowMessage(ErrorCode.FOREGROUND_SERVICE_START_FAILED.messageRes()))
            }
        }
    }

    fun syncNow() {
        if (syncing.value) return
        syncing.value = true
        viewModelScope.launch {
            try {
                when (val result = trackingRepository.syncPendingNow()) {
                    is AppResult.Success -> _events.send(DashboardEvent.ShowMessage(R.string.sync_complete_message))
                    is AppResult.Failure -> _events.send(DashboardEvent.ShowMessage(result.error.code.messageRes()))
                }
            } finally {
                syncing.value = false
            }
        }
    }
}
