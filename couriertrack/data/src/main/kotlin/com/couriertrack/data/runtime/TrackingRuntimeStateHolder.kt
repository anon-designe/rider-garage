package com.couriertrack.data.runtime

import com.couriertrack.common.result.ErrorCode
import com.couriertrack.domain.model.GeoFix
import com.couriertrack.domain.model.GpsSignalStatus
import com.couriertrack.domain.model.TrackingRuntimeState
import com.couriertrack.domain.repository.TrackingRuntimeStateStore
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

@Singleton
class TrackingRuntimeStateHolder @Inject constructor() : TrackingRuntimeStateStore {

    private val _state = MutableStateFlow(TrackingRuntimeState())
    override val state: StateFlow<TrackingRuntimeState> = _state.asStateFlow()

    override fun setServiceRunning(running: Boolean) {
        _state.update { it.copy(serviceRunning = running) }
    }

    override fun setGpsEnabled(enabled: Boolean) {
        _state.update { it.copy(gpsEnabled = enabled) }
    }

    override fun setLastFix(fix: GeoFix?) {
        _state.update { it.copy(lastFix = fix) }
    }

    override fun setGpsStatus(status: GpsSignalStatus) {
        _state.update { it.copy(gpsStatus = status) }
    }

    override fun setCurrentAccuracy(accuracyMeters: Float?) {
        _state.update { it.copy(currentAccuracyMeters = accuracyMeters) }
    }

    override fun setLastError(code: ErrorCode?) {
        _state.update { it.copy(lastError = code) }
    }

    override fun reset() {
        _state.value = TrackingRuntimeState()
    }
}
