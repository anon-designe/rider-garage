package com.couriertrack.presentation.dashboard

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Assessment
import androidx.compose.material.icons.rounded.BatteryChargingFull
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.CloudUpload
import androidx.compose.material.icons.rounded.GpsFixed
import androidx.compose.material.icons.rounded.GpsNotFixed
import androidx.compose.material.icons.rounded.LocalShipping
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Restaurant
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Storefront
import androidx.compose.material.icons.rounded.StopCircle
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material.icons.rounded.Timer
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.couriertrack.core.designsystem.components.DangerButton
import com.couriertrack.core.designsystem.components.ErrorBanner
import com.couriertrack.core.designsystem.components.GhostButton
import com.couriertrack.core.designsystem.components.InfoBanner
import com.couriertrack.core.designsystem.components.LiveDot
import com.couriertrack.core.designsystem.components.PrimaryButton
import com.couriertrack.core.designsystem.components.SecondaryButton
import com.couriertrack.core.designsystem.components.SectionCard
import com.couriertrack.core.designsystem.components.StatTile
import com.couriertrack.core.designsystem.components.StatusPill
import com.couriertrack.core.designsystem.theme.BrandGreen
import com.couriertrack.core.designsystem.theme.BrandRed
import com.couriertrack.core.designsystem.theme.Spacing
import com.couriertrack.domain.model.ActiveSession
import com.couriertrack.domain.model.AutoTrackingStatus
import com.couriertrack.domain.model.DeliveryPlatform
import com.couriertrack.presentation.R
import com.couriertrack.common.result.ErrorCode
import com.couriertrack.presentation.util.AutoAccessState
import com.couriertrack.presentation.util.checkTrackingPermissions
import com.couriertrack.presentation.util.formatDistance
import com.couriertrack.presentation.util.formatDuration
import com.couriertrack.presentation.util.gpsStatusColor
import com.couriertrack.presentation.util.gpsStatusLabel
import com.couriertrack.presentation.util.isLocationEnabled
import com.couriertrack.presentation.util.messageRes
import com.couriertrack.presentation.util.openAppSettings
import com.couriertrack.presentation.util.openBatteryOptimizationSettings
import com.couriertrack.presentation.util.openLocationSettings
import com.couriertrack.presentation.util.openNotificationListenerSettings
import com.couriertrack.presentation.util.openUsageAccessSettings
import com.couriertrack.presentation.util.platformLabel
import com.couriertrack.presentation.util.relativeTimeText
import com.couriertrack.presentation.util.rememberAutoAccessState
import com.couriertrack.presentation.util.rememberNowTicker
import com.couriertrack.presentation.util.rememberTrackingPermissions
import com.couriertrack.presentation.util.requiredTrackingPermissions

@Composable
fun DashboardScreen(
    onOpenActiveTracking: () -> Unit,
    onOpenSettings: () -> Unit = {},
    viewModel: DashboardViewModel = hiltViewModel(),
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val snackbarHostState = remember { SnackbarHostState() }
    val permissions = rememberTrackingPermissions().value
    val nowMs by rememberNowTicker()

    var refreshKey by remember { mutableIntStateOf(0) }
    val autoAccess = rememberAutoAccessState(refreshKey).value
    val autoPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { refreshKey++ }
    val autoNotificationLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { refreshKey++ }

    var showConsent by remember { mutableStateOf(false) }
    var showGpsDialog by remember { mutableStateOf(false) }
    var showApproxDialog by remember { mutableStateOf(false) }
    var showDeniedDialog by remember { mutableStateOf(false) }
    var showEndConfirm by remember { mutableStateOf(false) }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) {
        val state = checkTrackingPermissions(context)
        when {
            state.fineGranted -> {
                if (isLocationEnabled(context)) viewModel.startSession() else showGpsDialog = true
            }
            state.coarseGranted -> showApproxDialog = true
            else -> showDeniedDialog = true
        }
    }

    LaunchedEffect(
        uiState.autoMode,
        uiState.autoEnabled,
        autoAccess.allRequired,
        uiState.autoStatus.serviceRunning,
    ) {
        // Once every required permission/access is in place, arm the standby service without
        // waiting for the courier to find the button (e.g. right after granting permissions).
        if (uiState.autoMode && uiState.autoEnabled && autoAccess.allRequired &&
            !uiState.autoStatus.serviceRunning
        ) {
            viewModel.rearmAutoTracking()
        }
    }

    fun beginStartFlow() {
        val state = checkTrackingPermissions(context)
        when {
            !state.hasAnyLocation -> permissionLauncher.launch(requiredTrackingPermissions())
            !state.fineGranted -> showApproxDialog = true
            !isLocationEnabled(context) -> showGpsDialog = true
            else -> viewModel.startSession()
        }
    }

    LaunchedEffect(Unit) {
        viewModel.events.collect { event ->
            when (event) {
                DashboardEvent.NavigateToActiveTracking -> onOpenActiveTracking()
                is DashboardEvent.ShowMessage -> snackbarHostState.showSnackbar(context.getString(event.messageRes))
            }
        }
    }

    // --- Dialogs ---
    if (showConsent) {
        AlertDialog(
            onDismissRequest = { showConsent = false },
            icon = { Icon(Icons.Rounded.GpsFixed, contentDescription = null) },
            title = { Text(stringResource(R.string.consent_title)) },
            text = {
                Text(
                    text = stringResource(R.string.consent_body),
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier
                        .heightIn(max = 380.dp)
                        .verticalScroll(rememberScrollState()),
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    showConsent = false
                    beginStartFlow()
                }) { Text(stringResource(R.string.consent_confirm)) }
            },
            dismissButton = {
                TextButton(onClick = { showConsent = false }) { Text(stringResource(R.string.consent_decline)) }
            },
        )
    }

    if (showGpsDialog) {
        AlertDialog(
            onDismissRequest = { showGpsDialog = false },
            icon = { Icon(Icons.Rounded.GpsNotFixed, contentDescription = null) },
            title = { Text(stringResource(R.string.gps_dialog_title)) },
            text = { Text(stringResource(R.string.gps_dialog_body)) },
            confirmButton = {
                TextButton(onClick = {
                    showGpsDialog = false
                    openLocationSettings(context)
                }) { Text(stringResource(R.string.gps_dialog_open)) }
            },
            dismissButton = {
                TextButton(onClick = { showGpsDialog = false }) { Text(stringResource(R.string.action_cancel)) }
            },
        )
    }

    if (showApproxDialog) {
        AlertDialog(
            onDismissRequest = { showApproxDialog = false },
            icon = { Icon(Icons.Rounded.GpsNotFixed, contentDescription = null) },
            title = { Text(stringResource(R.string.approx_dialog_title)) },
            text = { Text(stringResource(R.string.approx_dialog_body)) },
            confirmButton = {
                TextButton(onClick = {
                    showApproxDialog = false
                    openAppSettings(context)
                }) { Text(stringResource(R.string.approx_dialog_open)) }
            },
            dismissButton = {
                TextButton(onClick = { showApproxDialog = false }) { Text(stringResource(R.string.action_cancel)) }
            },
        )
    }

    if (showDeniedDialog) {
        AlertDialog(
            onDismissRequest = { showDeniedDialog = false },
            icon = { Icon(Icons.Rounded.GpsNotFixed, contentDescription = null) },
            title = { Text(stringResource(R.string.permission_dialog_title)) },
            text = { Text(stringResource(R.string.permission_dialog_body)) },
            confirmButton = {
                TextButton(onClick = {
                    showDeniedDialog = false
                    openAppSettings(context)
                }) { Text(stringResource(R.string.action_open_settings)) }
            },
            dismissButton = {
                TextButton(onClick = { showDeniedDialog = false }) { Text(stringResource(R.string.action_cancel)) }
            },
        )
    }

    if (showEndConfirm) {
        AlertDialog(
            onDismissRequest = { showEndConfirm = false },
            icon = { Icon(Icons.Rounded.StopCircle, contentDescription = null) },
            title = { Text(stringResource(R.string.end_dialog_title)) },
            text = { Text(stringResource(R.string.end_dialog_body)) },
            confirmButton = {
                TextButton(onClick = {
                    showEndConfirm = false
                    viewModel.endSession()
                }) { Text(stringResource(R.string.end_dialog_confirm), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { showEndConfirm = false }) { Text(stringResource(R.string.action_cancel)) }
            },
        )
    }

    // --- Content ---
    Box(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Spacing.xl, vertical = Spacing.lg),
            verticalArrangement = Arrangement.spacedBy(Spacing.lg),
        ) {
            // Header
            Column {
                Text(
                    text = stringResource(R.string.dashboard_greeting),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(Spacing.xxs))
                Text(
                    text = uiState.profile?.name?.takeIf { it.isNotBlank() }
                        ?: stringResource(R.string.app_name),
                    style = MaterialTheme.typography.headlineMedium,
                    fontWeight = FontWeight.Bold,
                )
                val courierId = uiState.profile?.id
                if (!courierId.isNullOrBlank()) {
                    Spacer(Modifier.height(Spacing.xxs))
                    Text(
                        text = stringResource(R.string.dashboard_courier_id, courierId),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            if (uiState.autoMode) {
                AutoStatusCard(
                    status = uiState.autoStatus,
                    autoEnabled = uiState.autoEnabled,
                    sessionActive = uiState.snapshot.isTrackingActive,
                    sessionEndPending = uiState.snapshot.isEndPending,
                    nowMs = nowMs,
                    onRearm = viewModel::rearmAutoTracking,
                    onOpenSettings = onOpenSettings,
                )
                if (uiState.autoEnabled && (!autoAccess.allRequired ||
                        !autoAccess.batteryOptimizationIgnored ||
                        !uiState.autoStatus.serviceRunning)
                ) {
                    AutoSetupCard(
                        access = autoAccess,
                        onRequestLocation = { autoPermissionLauncher.launch(requiredTrackingPermissions()) },
                        onOpenLocationSettings = { openLocationSettings(context) },
                        onRequestNotifications = {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                autoNotificationLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                            } else {
                                openAppSettings(context)
                            }
                        },
                        onOpenNotificationAccess = { openNotificationListenerSettings(context) },
                        onOpenUsageAccess = { openUsageAccessSettings(context) },
                        onOpenBattery = { openBatteryOptimizationSettings(context) },
                    )
                }
            } else {
                StatusHeroCard(
                    session = uiState.snapshot.session,
                    serviceRunning = uiState.snapshot.runtime.serviceRunning,
                    nowMs = nowMs,
                    starting = uiState.starting,
                    ending = uiState.ending,
                    syncing = uiState.syncing,
                    onStartClick = { showConsent = true },
                    onEndClick = { showEndConfirm = true },
                    onViewLiveClick = onOpenActiveTracking,
                    onSyncClick = viewModel::syncNow,
                    onResumeClick = viewModel::resumeTracking,
                )

                val session = uiState.snapshot.session
                val runtime = uiState.snapshot.runtime
                if (session != null && !session.isEndPending) {
                    if (!uiState.isOnline) {
                        InfoBanner(
                            message = stringResource(R.string.tracking_offline_banner),
                            icon = Icons.Rounded.CloudUpload,
                            containerColor = MaterialTheme.colorScheme.tertiaryContainer,
                            contentColor = MaterialTheme.colorScheme.onTertiaryContainer,
                        )
                    }
                    if (!runtime.gpsEnabled) {
                        ErrorBanner(
                            message = stringResource(R.string.tracking_gps_disabled_banner),
                            onRetry = { openLocationSettings(context) },
                            retryLabel = stringResource(R.string.action_open_settings),
                        )
                    }
                    if (!runtime.serviceRunning && !uiState.starting) {
                        InfoBanner(
                            message = stringResource(R.string.tracking_service_stopped_banner),
                            icon = Icons.Rounded.WarningAmber,
                            containerColor = MaterialTheme.colorScheme.tertiaryContainer,
                            contentColor = MaterialTheme.colorScheme.onTertiaryContainer,
                            actionLabel = stringResource(R.string.tracking_resume_button),
                            onAction = viewModel::resumeTracking,
                        )
                    }
                }
                val lastError = runtime.lastError
                if (lastError != null && session != null && !session.isEndPending &&
                    lastError != ErrorCode.INSUFFICIENT_ACCURACY && lastError != ErrorCode.NO_ACTIVE_SESSION
                ) {
                    ErrorBanner(
                        message = stringResource(lastError.messageRes()),
                        onRetry = viewModel::syncNow,
                        retryLabel = stringResource(R.string.action_retry),
                    )
                }
            }

            val hasSession = uiState.snapshot.session != null
            // Live status metrics
            val gpsLabel = if (hasSession) {
                gpsStatusLabel(uiState.snapshot.runtime.gpsStatus)
            } else {
                if (permissions.hasAnyLocation) stringResource(R.string.gps_label_waiting)
                else stringResource(R.string.gps_label_insufficient)
            }
            val gpsColor = if (hasSession) {
                gpsStatusColor(uiState.snapshot.runtime.gpsStatus)
            } else {
                MaterialTheme.colorScheme.outline
            }
            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
                StatTile(
                    value = gpsLabel,
                    label = stringResource(R.string.dashboard_gps_label),
                    icon = if (hasSession) Icons.Rounded.GpsFixed else Icons.Rounded.GpsNotFixed,
                    accent = gpsColor,
                    modifier = Modifier.weight(1f),
                )
                StatTile(
                    value = stringResource(if (uiState.isOnline) R.string.internet_online else R.string.internet_offline),
                    label = stringResource(R.string.dashboard_internet_label),
                    icon = if (uiState.isOnline) Icons.Rounded.Wifi else Icons.Rounded.WifiOff,
                    accent = if (uiState.isOnline) BrandGreen else BrandRed,
                    modifier = Modifier.weight(1f),
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
                StatTile(
                    value = if (uiState.autoMode) {
                        uiState.autoStatus.activePlatform?.let { platformLabel(it) }
                            ?: stringResource(R.string.platform_auto)
                    } else {
                        platformLabel(uiState.selectedPlatform)
                    },
                    label = stringResource(R.string.dashboard_platform_label),
                    icon = Icons.Rounded.LocalShipping,
                    accent = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.weight(1f),
                )
                val activeSession = uiState.snapshot.session
                StatTile(
                    value = if (activeSession != null) {
                        formatDuration((nowMs - activeSession.startedAtMs).coerceAtLeast(0L))
                    } else {
                        "—"
                    },
                    label = stringResource(R.string.dashboard_duration_label),
                    icon = Icons.Rounded.Timer,
                    accent = MaterialTheme.colorScheme.secondary,
                    modifier = Modifier.weight(1f),
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
                StatTile(
                    value = relativeTimeText(uiState.snapshot.lastSyncedAtMs, nowMs),
                    label = stringResource(R.string.dashboard_last_sync_label),
                    icon = Icons.Rounded.Sync,
                    accent = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.weight(1f),
                )
                StatTile(
                    value = uiState.snapshot.queuedLocations.toString(),
                    label = stringResource(R.string.dashboard_pending_points, uiState.snapshot.queuedLocations),
                    icon = Icons.Rounded.CloudUpload,
                    accent = MaterialTheme.colorScheme.tertiary,
                    modifier = Modifier.weight(1f),
                )
            }

            // Platform selection (manual mode only; auto mode picks the platform from work)
            if (!uiState.autoMode) {
                val manualSession = uiState.snapshot.session
                SectionCard {
                    Text(
                        text = stringResource(R.string.dashboard_platform_card_title),
                        style = MaterialTheme.typography.titleMedium,
                    )
                    Spacer(Modifier.height(Spacing.xxs))
                    Text(
                        text = stringResource(
                            if (manualSession == null) R.string.dashboard_platform_card_subtitle
                            else R.string.dashboard_platform_locked,
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(Spacing.md))
                    Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                        DeliveryPlatform.entries.forEach { platform ->
                            PlatformChip(
                                platform = platform,
                                selected = uiState.selectedPlatform == platform,
                                enabled = manualSession == null && !uiState.starting,
                                onClick = { viewModel.selectPlatform(platform) },
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }
            }

            // Today's summary
            SectionCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Rounded.CheckCircle,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(20.dp),
                    )
                    Spacer(Modifier.width(Spacing.sm))
                    Text(
                        text = stringResource(R.string.dashboard_today_title),
                        style = MaterialTheme.typography.titleMedium,
                    )
                }
                Spacer(Modifier.height(Spacing.md))
                Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                    StatTile(
                        value = uiState.todaySummary.completedSessions.toString(),
                        label = stringResource(R.string.dashboard_today_sessions),
                        modifier = Modifier.weight(1f),
                    )
                    StatTile(
                        value = formatDuration(uiState.todaySummary.totalDurationMs),
                        label = stringResource(R.string.dashboard_today_duration),
                        modifier = Modifier.weight(1f),
                    )
                    StatTile(
                        value = formatDistance(uiState.todaySummary.totalDistanceMeters),
                        label = stringResource(R.string.dashboard_today_distance),
                        modifier = Modifier.weight(1f),
                    )
                }
            }

            Text(
                text = stringResource(R.string.dashboard_privacy_note),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(horizontal = Spacing.sm, vertical = Spacing.xs),
            )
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
private fun StatusHeroCard(
    session: ActiveSession?,
    serviceRunning: Boolean,
    nowMs: Long,
    starting: Boolean,
    ending: Boolean,
    syncing: Boolean,
    onStartClick: () -> Unit,
    onEndClick: () -> Unit,
    onViewLiveClick: () -> Unit,
    onSyncClick: () -> Unit,
    onResumeClick: () -> Unit,
) {
    val active = session != null && !session.isEndPending
    val pending = session?.isEndPending == true
    val container = when {
        active -> MaterialTheme.colorScheme.primaryContainer
        pending -> MaterialTheme.colorScheme.tertiaryContainer
        else -> MaterialTheme.colorScheme.surface
    }
    val content = when {
        active -> MaterialTheme.colorScheme.onPrimaryContainer
        pending -> MaterialTheme.colorScheme.onTertiaryContainer
        else -> MaterialTheme.colorScheme.onSurface
    }
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(24.dp),
        color = container,
        contentColor = content,
        border = if (!active && !pending) BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.65f)) else null,
        shadowElevation = if (active || pending) 0.dp else 1.dp,
    ) {
        Column(modifier = Modifier.padding(Spacing.xl)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                when {
                    active -> {
                        LiveDot(color = BrandGreen, size = 9.dp)
                        Spacer(Modifier.width(Spacing.md))
                    }
                    pending -> {
                        LiveDot(color = MaterialTheme.colorScheme.tertiary, size = 9.dp, pulsing = false)
                        Spacer(Modifier.width(Spacing.md))
                    }
                    else -> {
                        Icon(
                            imageVector = Icons.Rounded.StopCircle,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(22.dp),
                        )
                        Spacer(Modifier.width(Spacing.sm))
                    }
                }
                Text(
                    text = stringResource(
                        when {
                            active -> R.string.dashboard_status_active_title
                            pending -> R.string.dashboard_status_ending_title
                            else -> R.string.dashboard_status_not_tracking_title
                        },
                    ),
                    style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.weight(1f),
                )
                when {
                    active -> StatusPill(
                        text = platformLabel(session!!.platform),
                        containerColor = BrandGreen,
                        contentColor = Color.White,
                    )
                    pending -> StatusPill(
                        text = stringResource(R.string.tracking_status_ending),
                        containerColor = MaterialTheme.colorScheme.onTertiaryContainer,
                        contentColor = MaterialTheme.colorScheme.tertiaryContainer,
                    )
                }
            }

            Spacer(Modifier.height(Spacing.sm))
            if (active && session != null) {
                Text(
                    text = formatDuration((nowMs - session.startedAtMs).coerceAtLeast(0L)),
                    style = MaterialTheme.typography.displaySmall,
                    fontWeight = FontWeight.Bold,
                )
                Spacer(Modifier.height(Spacing.xxs))
                Text(
                    text = stringResource(R.string.dashboard_status_active_body),
                    style = MaterialTheme.typography.bodyMedium,
                    color = content.copy(alpha = 0.82f),
                )
                Spacer(Modifier.height(Spacing.lg))
                DangerButton(
                    text = stringResource(R.string.dashboard_end_session),
                    onClick = onEndClick,
                    loading = ending,
                    enabled = !ending,
                    leadingIcon = Icons.Rounded.StopCircle,
                )
                Spacer(Modifier.height(Spacing.sm))
                SecondaryButton(
                    text = stringResource(R.string.dashboard_view_live),
                    onClick = onViewLiveClick,
                    enabled = !ending,
                )
                if (!serviceRunning && !starting) {
                    Spacer(Modifier.height(Spacing.sm))
                    GhostButton(
                        text = stringResource(R.string.tracking_resume_button),
                        onClick = onResumeClick,
                        leadingIcon = Icons.Rounded.PlayArrow,
                        contentColor = content,
                    )
                }
            } else if (pending && session != null) {
                Text(
                    text = stringResource(R.string.dashboard_status_ending_body),
                    style = MaterialTheme.typography.bodyMedium,
                    color = content.copy(alpha = 0.82f),
                )
                Spacer(Modifier.height(Spacing.lg))
                PrimaryButton(
                    text = stringResource(R.string.action_sync_now),
                    onClick = onSyncClick,
                    loading = syncing,
                    enabled = !syncing,
                    leadingIcon = Icons.Rounded.Sync,
                    containerColor = MaterialTheme.colorScheme.tertiary,
                    contentColor = MaterialTheme.colorScheme.onTertiary,
                )
            } else {
                Text(
                    text = stringResource(R.string.dashboard_status_not_tracking_body),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(Spacing.lg))
                PrimaryButton(
                    text = stringResource(R.string.dashboard_start_session),
                    onClick = onStartClick,
                    loading = starting,
                    enabled = !starting,
                    leadingIcon = Icons.Rounded.PlayArrow,
                )
            }
        }
    }
}

@Composable
private fun PlatformChip(
    platform: DeliveryPlatform,
    selected: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val icon = platformIcon(platform)
    val container = when {
        selected -> MaterialTheme.colorScheme.primary
        else -> MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f)
    }
    val contentColor = when {
        selected -> MaterialTheme.colorScheme.onPrimary
        enabled -> MaterialTheme.colorScheme.onSurface
        else -> MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f)
    }
    Surface(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.height(48.dp),
        shape = RoundedCornerShape(14.dp),
        color = container,
        contentColor = contentColor,
        border = if (selected) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.7f)),
    ) {
        Row(
            modifier = Modifier.fillMaxSize(),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(Spacing.xs))
            Text(
                text = platformLabel(platform),
                style = MaterialTheme.typography.titleSmall,
                maxLines = 1,
            )
        }
    }
}

private fun platformIcon(platform: DeliveryPlatform): ImageVector = when (platform) {
    DeliveryPlatform.WOLT -> Icons.Rounded.Storefront
    DeliveryPlatform.EFOOD -> Icons.Rounded.Restaurant
    DeliveryPlatform.OTHER -> Icons.Rounded.MoreHoriz
}

@Composable
private fun AutoStatusCard(
    status: AutoTrackingStatus,
    autoEnabled: Boolean,
    sessionActive: Boolean,
    sessionEndPending: Boolean,
    nowMs: Long,
    onRearm: () -> Unit,
    onOpenSettings: () -> Unit,
) {
    val active = autoEnabled && status.serviceRunning && status.workActive && sessionActive && !sessionEndPending
    val working = autoEnabled && status.serviceRunning && status.workActive && !active
    val armed = autoEnabled && status.serviceRunning && !status.workActive && !sessionEndPending
    val paused = autoEnabled && !status.serviceRunning
    val container = when {
        active -> MaterialTheme.colorScheme.primaryContainer
        working || sessionEndPending -> MaterialTheme.colorScheme.tertiaryContainer
        else -> MaterialTheme.colorScheme.surface
    }
    val content = when {
        active -> MaterialTheme.colorScheme.onPrimaryContainer
        working || sessionEndPending -> MaterialTheme.colorScheme.onTertiaryContainer
        else -> MaterialTheme.colorScheme.onSurface
    }
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(24.dp),
        color = container,
        contentColor = content,
        border = if (active || working || sessionEndPending) {
            null
        } else {
            BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.65f))
        },
    ) {
        Column(modifier = Modifier.padding(Spacing.xl)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (active) {
                    LiveDot(color = BrandGreen, size = 9.dp)
                    Spacer(Modifier.width(Spacing.md))
                } else {
                    Icon(
                        imageVector = Icons.Rounded.Bolt,
                        contentDescription = null,
                        tint = if (working || sessionEndPending) {
                            MaterialTheme.colorScheme.tertiary
                        } else {
                            MaterialTheme.colorScheme.primary
                        },
                        modifier = Modifier.size(22.dp),
                    )
                    Spacer(Modifier.width(Spacing.sm))
                }
                Text(
                    text = stringResource(
                        when {
                            !autoEnabled -> R.string.auto_status_off_title
                            sessionEndPending -> R.string.dashboard_status_ending_title
                            paused -> R.string.auto_status_paused_title
                            active -> R.string.auto_status_active_title
                            working -> if (status.lastError != null) {
                                R.string.auto_status_work_pending_title
                            } else {
                                R.string.auto_status_active_title
                            }
                            else -> R.string.auto_status_ready_title
                        },
                    ),
                    style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.weight(1f),
                )
                if (active) {
                    status.activePlatform?.let {
                        StatusPill(
                            text = platformLabel(it),
                            containerColor = BrandGreen,
                            contentColor = Color.White,
                        )
                    }
                } else if (working && !sessionEndPending) {
                    status.activePlatform?.let {
                        StatusPill(
                            text = platformLabel(it),
                            containerColor = MaterialTheme.colorScheme.onTertiaryContainer,
                            contentColor = MaterialTheme.colorScheme.tertiaryContainer,
                        )
                    }
                }
            }

            Spacer(Modifier.height(Spacing.sm))
            val platformText = status.activePlatform?.let { platformLabel(it) } ?: stringResource(R.string.platform_auto)
            when {
                !autoEnabled -> {
                    Text(
                        text = stringResource(R.string.auto_status_off_body),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(Spacing.lg))
                    SecondaryButton(
                        text = stringResource(R.string.auto_action_open_settings),
                        onClick = onOpenSettings,
                        leadingIcon = Icons.Rounded.Settings,
                    )
                }

                sessionEndPending -> {
                    Text(
                        text = stringResource(R.string.auto_status_ending_body),
                        style = MaterialTheme.typography.bodyMedium,
                        color = content.copy(alpha = 0.85f),
                    )
                }

                paused -> {
                    Text(
                        text = stringResource(R.string.auto_status_paused_body),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(Spacing.lg))
                    PrimaryButton(
                        text = stringResource(R.string.auto_action_rearm),
                        onClick = onRearm,
                        leadingIcon = Icons.Rounded.PlayArrow,
                    )
                }

                working -> {
                    Text(
                        text = if (status.lastError != null) {
                            stringResource(R.string.auto_error_retrying)
                        } else {
                            stringResource(R.string.auto_status_work_pending_body, platformText)
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = content.copy(alpha = 0.85f),
                    )
                }

                active -> {
                    Text(
                        text = stringResource(R.string.auto_status_active_body, platformText),
                        style = MaterialTheme.typography.bodyMedium,
                        color = content.copy(alpha = 0.85f),
                    )
                    val idleEndsAtMs = status.idleEndsAtMs
                    if (idleEndsAtMs != null && idleEndsAtMs > nowMs) {
                        Spacer(Modifier.height(Spacing.xs))
                        Text(
                            text = stringResource(
                                R.string.auto_status_idle_countdown,
                                formatDuration(idleEndsAtMs - nowMs),
                            ),
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }

                else -> {
                    Text(
                        text = stringResource(R.string.auto_status_ready_body),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            val lastStarted = status.lastAutoStartAtMs
            val lastEnded = status.lastAutoEndAtMs
            if (autoEnabled && (armed || lastStarted != null || lastEnded != null)) {
                Spacer(Modifier.height(Spacing.sm))
                if (lastStarted != null) {
                    Text(
                        text = stringResource(
                            R.string.auto_last_started,
                            relativeTimeText(lastStarted, nowMs),
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = content.copy(alpha = 0.7f),
                    )
                }
                if (lastEnded != null) {
                    Text(
                        text = stringResource(
                            R.string.auto_last_ended,
                            relativeTimeText(lastEnded, nowMs),
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = content.copy(alpha = 0.7f),
                    )
                }
            }
        }
    }
}

@Composable
private fun AutoSetupCard(
    access: AutoAccessState,
    onRequestLocation: () -> Unit,
    onOpenLocationSettings: () -> Unit,
    onRequestNotifications: () -> Unit,
    onOpenNotificationAccess: () -> Unit,
    onOpenUsageAccess: () -> Unit,
    onOpenBattery: () -> Unit,
) {
    SectionCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                imageVector = Icons.Rounded.Bolt,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(20.dp),
            )
            Spacer(Modifier.width(Spacing.sm))
            Text(
                text = stringResource(R.string.auto_setup_title),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.weight(1f),
            )
        }
        Spacer(Modifier.height(Spacing.xs))
        Text(
            text = stringResource(R.string.auto_setup_subtitle),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(Spacing.sm))
        SetupRow(
            ok = access.fineLocation,
            icon = if (access.fineLocation) Icons.Rounded.CheckCircle else Icons.Rounded.LocationOn,
            title = stringResource(R.string.auto_setup_location_title),
            description = stringResource(R.string.auto_setup_location_desc),
            actionLabel = if (!access.fineLocation) stringResource(R.string.auto_setup_grant) else null,
            onAction = onRequestLocation,
        )
        SetupRow(
            ok = access.gpsEnabled,
            icon = if (access.gpsEnabled) Icons.Rounded.CheckCircle else Icons.Rounded.GpsNotFixed,
            title = stringResource(R.string.auto_setup_gps_title),
            description = stringResource(R.string.auto_setup_gps_desc),
            actionLabel = if (!access.gpsEnabled) stringResource(R.string.auto_setup_open) else null,
            onAction = onOpenLocationSettings,
        )
        SetupRow(
            ok = access.notificationsGranted,
            icon = if (access.notificationsGranted) Icons.Rounded.CheckCircle else Icons.Rounded.Notifications,
            title = stringResource(R.string.auto_setup_notifications_title),
            description = stringResource(R.string.auto_setup_notifications_desc),
            actionLabel = if (!access.notificationsGranted) stringResource(R.string.auto_setup_grant) else null,
            onAction = onRequestNotifications,
        )
        SetupRow(
            ok = access.notificationAccess,
            icon = if (access.notificationAccess) Icons.Rounded.CheckCircle else Icons.Rounded.Notifications,
            title = stringResource(R.string.auto_setup_listener_title),
            description = stringResource(R.string.auto_setup_listener_desc),
            actionLabel = if (!access.notificationAccess) stringResource(R.string.auto_setup_grant) else null,
            onAction = onOpenNotificationAccess,
        )
        SetupRow(
            ok = access.usageAccess,
            icon = if (access.usageAccess) Icons.Rounded.CheckCircle else Icons.Rounded.Assessment,
            title = stringResource(R.string.auto_setup_usage_title),
            description = stringResource(R.string.auto_setup_usage_desc),
            actionLabel = if (!access.usageAccess) stringResource(R.string.auto_setup_grant) else null,
            onAction = onOpenUsageAccess,
        )
        SetupRow(
            ok = access.batteryOptimizationIgnored,
            icon = if (access.batteryOptimizationIgnored) {
                Icons.Rounded.CheckCircle
            } else {
                Icons.Rounded.BatteryChargingFull
            },
            title = stringResource(R.string.auto_setup_battery_title),
            description = stringResource(R.string.auto_setup_battery_desc),
            actionLabel = if (!access.batteryOptimizationIgnored) {
                stringResource(R.string.auto_setup_open)
            } else {
                null
            },
            onAction = onOpenBattery,
            optionalLabel = if (!access.batteryOptimizationIgnored) {
                stringResource(R.string.auto_setup_optional)
            } else {
                null
            },
        )
    }
}

@Composable
private fun SetupRow(
    ok: Boolean,
    icon: ImageVector,
    title: String,
    description: String,
    actionLabel: String?,
    onAction: () -> Unit,
    optionalLabel: String? = null,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = Spacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = if (ok) BrandGreen else MaterialTheme.colorScheme.tertiary,
            modifier = Modifier.size(20.dp),
        )
        Spacer(Modifier.width(Spacing.sm))
        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleSmall,
                )
                if (optionalLabel != null) {
                    Spacer(Modifier.width(Spacing.xs))
                    Text(
                        text = "· $optionalLabel",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            Text(
                text = description,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (actionLabel != null) {
            Spacer(Modifier.width(Spacing.xs))
            TextButton(onClick = onAction) {
                Text(text = actionLabel, style = MaterialTheme.typography.labelLarge)
            }
        }
    }
}
