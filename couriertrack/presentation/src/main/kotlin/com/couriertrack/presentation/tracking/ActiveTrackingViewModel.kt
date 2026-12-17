package com.couriertrack.presentation.tracking

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.couriertrack.domain.model.ActiveSession
import com.couriertrack.domain.model.CourierProfile
import com.couriertrack.domain.model.TrackingRuntimeState
import com.couriertrack.domain.repository.AuthRepository
import com.couriertrack.domain.repository.ConnectivityObserver
import com.couriertrack.domain.repository.SettingsRepository
import com.couriertrack.domain.repository.TrackingRepository
import com.couriertrack.domain.repository.TrackingServiceLauncher
import dagger.hilt.android.lifecycle.HiltViewModel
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

data class ActiveTrackingUiState(
    val session: ActiveSession? = null,
    val runtime: TrackingRuntimeState = TrackingRuntimeState(),
    val queuedLocations: Int = 0,
    val lastSyncedAtMs: Long? = null,
    val isOnline: Boolean = true,
    val profile: CourierProfile? = null,
    val minAccuracyMeters: Int = 100,
    val ending: Boolean = false,
    val syncing: Boolean = false,
)

sealed interface ActiveTrackingEvent {
    data object Ended : ActiveTrackingEvent
}

@HiltViewModel
class ActiveTrackingViewModel @Inject constructor(
    private val trackingRepository: TrackingRepository,
    private val authRepository: AuthRepository,
    private val connectivityObserver: ConnectivityObserver,
    private val settingsRepository: SettingsRepository,
    private val serviceLauncher: TrackingServiceLauncher,
) : ViewModel() {

    private val ending = MutableStateFlow(false)
    private val syncing = MutableStateFlow(false)

    private val _events = Channel<ActiveTrackingEvent>(Channel.BUFFERED)
    val events: Flow<ActiveTrackingEvent> = _events.receiveAsFlow()

    private data class Meta(val ending: Boolean, val syncing: Boolean)

    val uiState: StateFlow<ActiveTrackingUiState> = combine(
        combine(
            trackingRepository.observeSnapshot(),
            connectivityObserver.isOnline,
            authRepository.observeProfile(),
            settingsRepository.settings,
        ) { snapshot, online, profile, settings ->
            ActiveTrackingUiState(
                session = snapshot.session,
                runtime = snapshot.runtime,
                queuedLocations = snapshot.queuedLocations,
                lastSyncedAtMs = snapshot.lastSyncedAtMs,
                isOnline = online,
                profile = profile,
                minAccuracyMeters = settings.minAccuracyMeters,
            )
        },
        combine(ending, syncing) { isEnding, isSyncing -> Meta(isEnding, isSyncing) },
    ) { base, meta ->
        base.copy(ending = meta.ending, syncing = meta.syncing)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ActiveTrackingUiState())

    fun endSession() {
        if (ending.value) return
        ending.value = true
        viewModelScope.launch {
            try {
                // Stop the foreground service first so collection ends immediately, then
                // ask the repository to flush + confirm the end with the backend.
                serviceLauncher.stop()
                trackingRepository.endSession()
            } finally {
                ending.value = false
                _events.send(ActiveTrackingEvent.Ended)
            }
        }
    }

    fun retrySync() {
        if (syncing.value) return
        syncing.value = true
        viewModelScope.launch {
            try {
                trackingRepository.syncPendingNow()
            } finally {
                syncing.value = false
            }
        }
    }

    fun resumeTracking() {
        serviceLauncher.start()
    }
}
