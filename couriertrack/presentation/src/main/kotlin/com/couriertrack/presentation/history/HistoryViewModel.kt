package com.couriertrack.presentation.history

import androidx.annotation.StringRes
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.couriertrack.common.result.AppResult
import com.couriertrack.domain.model.TrackingSession
import com.couriertrack.domain.repository.TrackingRepository
import com.couriertrack.presentation.util.messageRes
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class HistoryUiState(
    val items: List<TrackingSession> = emptyList(),
    val page: Int = 1,
    val hasMore: Boolean = false,
    val loadingInitial: Boolean = false,
    val loadingMore: Boolean = false,
    val fromCache: Boolean = false,
    @StringRes val warningRes: Int? = null,
    @StringRes val errorRes: Int? = null,
    val selected: TrackingSession? = null,
)

@HiltViewModel
class HistoryViewModel @Inject constructor(
    private val trackingRepository: TrackingRepository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(HistoryUiState())
    val uiState: StateFlow<HistoryUiState> = _uiState.asStateFlow()

    private var requestInFlight = false

    /** Called each time the history tab becomes visible; keeps previous items while refreshing. */
    fun refresh() {
        if (requestInFlight) return
        requestInFlight = true
        _uiState.update { it.copy(loadingInitial = it.items.isEmpty(), errorRes = null) }
        viewModelScope.launch {
            try {
                when (val result = trackingRepository.getSessionHistory(page = 1, pageSize = PAGE_SIZE, forceRefresh = true)) {
                    is AppResult.Success -> _uiState.update {
                        it.copy(
                            items = result.data.items,
                            page = 1,
                            hasMore = result.data.hasMore,
                            fromCache = result.data.fromCache,
                            warningRes = result.data.warning?.messageRes(),
                            errorRes = null,
                        )
                    }

                    is AppResult.Failure -> _uiState.update {
                        if (it.items.isEmpty()) {
                            it.copy(errorRes = result.error.code.messageRes())
                        } else {
                            it.copy(errorRes = result.error.code.messageRes())
                        }
                    }
                }
            } finally {
                requestInFlight = false
                _uiState.update { it.copy(loadingInitial = false) }
            }
        }
    }

    fun loadMore() {
        val current = _uiState.value
        if (requestInFlight || !current.hasMore) return
        requestInFlight = true
        _uiState.update { it.copy(loadingMore = true) }
        viewModelScope.launch {
            try {
                val nextPage = current.page + 1
                when (val result = trackingRepository.getSessionHistory(nextPage, PAGE_SIZE, forceRefresh = true)) {
                    is AppResult.Success -> _uiState.update { state ->
                        val merged = (state.items + result.data.items).distinctBy { it.sessionId }
                        state.copy(
                            items = merged,
                            page = nextPage,
                            hasMore = result.data.hasMore,
                            fromCache = result.data.fromCache,
                            warningRes = result.data.warning?.messageRes(),
                            errorRes = null,
                        )
                    }

                    is AppResult.Failure -> _uiState.update {
                        it.copy(errorRes = result.error.code.messageRes())
                    }
                }
            } finally {
                requestInFlight = false
                _uiState.update { it.copy(loadingMore = false) }
            }
        }
    }

    fun select(session: TrackingSession?) {
        _uiState.update { it.copy(selected = session) }
    }

    private companion object {
        const val PAGE_SIZE = 20
    }
}
