package com.couriertrack.presentation.tracking

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.CloudUpload
import androidx.compose.material.icons.rounded.GpsFixed
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.MyLocation
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material.icons.rounded.StopCircle
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material.icons.rounded.Timer
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.couriertrack.common.result.ErrorCode
import com.couriertrack.core.designsystem.components.DangerButton
import com.couriertrack.core.designsystem.components.ErrorBanner
import com.couriertrack.core.designsystem.components.InfoBanner
import com.couriertrack.core.designsystem.components.LoadingIndicator
import com.couriertrack.core.designsystem.components.PrimaryButton
import com.couriertrack.core.designsystem.components.SectionCard
import com.couriertrack.core.designsystem.components.StatTile
import com.couriertrack.core.designsystem.components.StatusPill
import com.couriertrack.core.designsystem.theme.BrandGreen
import com.couriertrack.core.designsystem.theme.Spacing
import com.couriertrack.domain.model.ActiveSession
import com.couriertrack.domain.model.GpsSignalStatus
import com.couriertrack.domain.model.TrackingRuntimeState
import com.couriertrack.presentation.R
import com.couriertrack.presentation.util.formatAccuracy
import com.couriertrack.presentation.util.formatCoordinate
import com.couriertrack.presentation.util.formatDuration
import com.couriertrack.presentation.util.formatSpeed
import com.couriertrack.presentation.util.formatTime
import com.couriertrack.presentation.util.gpsStatusColor
import com.couriertrack.presentation.util.gpsStatusLabel
import com.couriertrack.presentation.util.messageRes
import com.couriertrack.presentation.util.openLocationSettings
import com.couriertrack.presentation.util.platformLabel
import com.couriertrack.presentation.util.relativeTimeText
import com.couriertrack.presentation.util.rememberNowTicker
import java.util.Locale

@Composable
fun ActiveTrackingScreen(
    onBack: () -> Unit,
    onEnded: () -> Unit,
    viewModel: ActiveTrackingViewModel = hiltViewModel(),
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val snackbarHostState = remember { SnackbarHostState() }
    val nowMs by rememberNowTicker()
    var hadSession by remember { mutableStateOf(false) }
    var navigated by remember { mutableStateOf(false) }

    fun finishOnce() {
        if (!navigated) {
            navigated = true
            onEnded()
        }
    }

    LaunchedEffect(uiState.session) {
        if (uiState.session != null) {
            hadSession = true
        } else if (hadSession) {
            // Session was ended elsewhere (e.g. notification action or server expiry).
            finishOnce()
        }
    }
    LaunchedEffect(Unit) {
        viewModel.events.collect { event ->
            when (event) {
                ActiveTrackingEvent.Ended -> finishOnce()
            }
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        val session = uiState.session
        if (session == null) {
            if (!hadSession) {
                LoadingIndicator(
                    text = stringResource(R.string.history_loading),
                    modifier = Modifier.align(Alignment.Center),
                )
            }
        } else {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .systemBarsPadding()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = Spacing.xl, vertical = Spacing.sm),
                verticalArrangement = Arrangement.spacedBy(Spacing.lg),
            ) {
                // Top bar
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    IconButton(onClick = onBack, enabled = !uiState.ending) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                            contentDescription = stringResource(R.string.action_back),
                        )
                    }
                    Spacer(Modifier.width(Spacing.xs))
                    Text(
                        text = stringResource(R.string.tracking_title),
                        style = MaterialTheme.typography.titleLarge,
                        modifier = Modifier.weight(1f),
                    )
                    StatusPill(
                        text = stringResource(
                            if (session.isEndPending) R.string.tracking_status_ending else R.string.tracking_status_active,
                        ),
                        containerColor = if (session.isEndPending) {
                            MaterialTheme.colorScheme.tertiaryContainer
                        } else {
                            BrandGreen.copy(alpha = 0.16f)
                        },
                        contentColor = if (session.isEndPending) {
                            MaterialTheme.colorScheme.onTertiaryContainer
                        } else {
                            BrandGreen
                        },
                    )
                }

                LiveMapCard(fix = uiState.runtime.lastFix)

                DurationHeroCard(session = session, nowMs = nowMs)

                val autoMode = uiState.profile?.isAutoModeEligible == true
                // Status banners
                if (autoMode) {
                    InfoBanner(
                        message = stringResource(R.string.tracking_auto_managed_banner),
                        icon = Icons.Rounded.Bolt,
                        containerColor = MaterialTheme.colorScheme.primaryContainer,
                        contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                    )
                }
                if (!uiState.isOnline) {
                    InfoBanner(
                        message = stringResource(R.string.tracking_offline_banner),
                        icon = Icons.Rounded.CloudOff,
                        containerColor = MaterialTheme.colorScheme.tertiaryContainer,
                        contentColor = MaterialTheme.colorScheme.onTertiaryContainer,
                    )
                }
                if (session.isEndPending) {
                    InfoBanner(
                        message = stringResource(R.string.tracking_pending_end_banner),
                        icon = Icons.Rounded.CloudUpload,
                        containerColor = MaterialTheme.colorScheme.tertiaryContainer,
                        contentColor = MaterialTheme.colorScheme.onTertiaryContainer,
                        actionLabel = stringResource(R.string.action_sync_now),
                        onAction = viewModel::retrySync,
                    )
                }
                if (!autoMode && !uiState.runtime.serviceRunning && !session.isEndPending) {
                    InfoBanner(
                        message = stringResource(R.string.tracking_service_stopped_banner),
                        icon = Icons.Rounded.WarningAmber,
                        containerColor = MaterialTheme.colorScheme.tertiaryContainer,
                        contentColor = MaterialTheme.colorScheme.onTertiaryContainer,
                        actionLabel = stringResource(R.string.tracking_resume_button),
                        onAction = viewModel::resumeTracking,
                    )
                }
                if (!uiState.runtime.gpsEnabled) {
                    ErrorBanner(
                        message = stringResource(R.string.tracking_gps_disabled_banner),
                        onRetry = { openLocationSettings(context) },
                        retryLabel = stringResource(R.string.action_open_settings),
                    )
                }
                val lastError = uiState.runtime.lastError
                if (!session.isEndPending && lastError != null &&
                    lastError != ErrorCode.INSUFFICIENT_ACCURACY && lastError != ErrorCode.NO_ACTIVE_SESSION
                ) {
                    ErrorBanner(
                        message = stringResource(lastError.messageRes()),
                        onRetry = viewModel::retrySync,
                        retryLabel = stringResource(R.string.action_retry),
                    )
                }

                MetricsCard(
                    session = session,
                    runtime = uiState.runtime,
                    queuedLocations = uiState.queuedLocations,
                    lastSyncedAtMs = uiState.lastSyncedAtMs,
                    nowMs = nowMs,
                )

                // End / confirm button. In auto mode the session ends by itself when work stops.
                if (session.isEndPending) {
                    PrimaryButton(
                        text = stringResource(R.string.tracking_confirm_end_button),
                        onClick = viewModel::retrySync,
                        loading = uiState.syncing,
                        enabled = !uiState.syncing,
                        leadingIcon = Icons.Rounded.Sync,
                    )
                } else if (!autoMode) {
                    DangerButton(
                        text = stringResource(R.string.tracking_end_button),
                        onClick = viewModel::endSession,
                        loading = uiState.ending,
                        enabled = !uiState.ending,
                        leadingIcon = Icons.Rounded.StopCircle,
                    )
                }
                Spacer(Modifier.height(Spacing.sm))
            }
        }

        SnackbarHost(
            hostState = snackbarHostState,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(Spacing.lg),
        )
    }
}

@Composable
private fun DurationHeroCard(
    session: ActiveSession,
    nowMs: Long,
) {
    SectionCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = stringResource(R.string.tracking_duration_label),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(Spacing.xxs))
                Text(
                    text = formatDuration((nowMs - session.startedAtMs).coerceAtLeast(0L)),
                    style = MaterialTheme.typography.headlineLarge,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(Spacing.xs))
                Text(
                    text = stringResource(
                        R.string.tracking_started_at,
                        formatTime(session.startedAtMs, Locale.getDefault()),
                    ),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Spacer(Modifier.width(Spacing.md))
            StatusPill(
                text = platformLabel(session.platform),
                containerColor = MaterialTheme.colorScheme.primaryContainer,
                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
            )
        }
    }
}

@Composable
private fun MetricsCard(
    session: ActiveSession,
    runtime: TrackingRuntimeState,
    queuedLocations: Int,
    lastSyncedAtMs: Long?,
    nowMs: Long,
) {
    val fix = runtime.lastFix
    val gpsStatusText = gpsStatusLabel(runtime.gpsStatus)
    SectionCard {
        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            StatTile(
                value = fix?.let { formatCoordinate(it.latitude) } ?: "—",
                label = stringResource(R.string.tracking_lat_label),
                icon = Icons.Rounded.MyLocation,
                accent = MaterialTheme.colorScheme.primary,
                modifier = Modifier.weight(1f),
            )
            StatTile(
                value = fix?.let { formatCoordinate(it.longitude) } ?: "—",
                label = stringResource(R.string.tracking_lng_label),
                icon = Icons.Rounded.LocationOn,
                accent = MaterialTheme.colorScheme.primary,
                modifier = Modifier.weight(1f),
            )
        }
        Spacer(Modifier.height(Spacing.sm))
        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            StatTile(
                value = formatAccuracy(runtime.currentAccuracyMeters ?: fix?.accuracyMeters),
                label = stringResource(R.string.tracking_accuracy_label),
                icon = Icons.Rounded.GpsFixed,
                accent = gpsStatusColor(runtime.gpsStatus),
                modifier = Modifier.weight(1f),
            )
            StatTile(
                value = formatSpeed(fix?.speedMps),
                label = stringResource(R.string.tracking_speed_label),
                icon = Icons.Rounded.Speed,
                accent = MaterialTheme.colorScheme.secondary,
                modifier = Modifier.weight(1f),
            )
        }
        Spacer(Modifier.height(Spacing.sm))
        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            StatTile(
                value = if (gpsStatusText.isBlank()) "—" else gpsStatusText,
                label = stringResource(R.string.dashboard_gps_label),
                icon = Icons.Rounded.Timer,
                accent = gpsStatusColor(runtime.gpsStatus),
                modifier = Modifier.weight(1f),
            )
            StatTile(
                value = when {
                    session.isEndPending -> stringResource(R.string.tracking_status_ending)
                    else -> relativeTimeText(lastSyncedAtMs, nowMs)
                },
                label = stringResource(R.string.tracking_last_sync_label),
                icon = Icons.Rounded.Sync,
                accent = MaterialTheme.colorScheme.primary,
                modifier = Modifier.weight(1f),
            )
        }
        Spacer(Modifier.height(Spacing.sm))
        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            StatTile(
                value = stringResource(R.string.tracking_queue_points, queuedLocations),
                label = stringResource(R.string.tracking_queue_label),
                icon = Icons.Rounded.CloudUpload,
                accent = if (queuedLocations > 0) MaterialTheme.colorScheme.tertiary else BrandGreen,
                modifier = Modifier.weight(1f),
            )
            StatTile(
                value = platformLabel(session.platform),
                label = stringResource(R.string.dashboard_platform_label),
                icon = Icons.Rounded.PlayArrow,
                accent = MaterialTheme.colorScheme.secondary,
                modifier = Modifier.weight(1f),
            )
        }
    }
}
