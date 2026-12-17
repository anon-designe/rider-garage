package com.couriertrack.presentation.history

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.LocalShipping
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Straighten
import androidx.compose.material.icons.rounded.StopCircle
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material.icons.rounded.Tag
import androidx.compose.material.icons.rounded.Timer
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.couriertrack.core.designsystem.components.EmptyState
import com.couriertrack.core.designsystem.components.ErrorBanner
import com.couriertrack.core.designsystem.components.InfoBanner
import com.couriertrack.core.designsystem.components.InfoRow
import com.couriertrack.core.designsystem.components.LoadingIndicator
import com.couriertrack.core.designsystem.components.SecondaryButton
import com.couriertrack.core.designsystem.components.StatusPill
import com.couriertrack.core.designsystem.theme.BrandAmber
import com.couriertrack.core.designsystem.theme.BrandAmberDark
import com.couriertrack.core.designsystem.theme.BrandGreen
import com.couriertrack.core.designsystem.theme.Spacing
import com.couriertrack.domain.model.SessionSyncStatus
import com.couriertrack.domain.model.TrackingSession
import com.couriertrack.presentation.R
import com.couriertrack.presentation.util.formatDateTime
import com.couriertrack.presentation.util.formatDistance
import com.couriertrack.presentation.util.formatDuration
import com.couriertrack.presentation.util.platformLabel
import com.couriertrack.presentation.util.syncStatusLabel
import java.util.Locale

@Composable
fun HistoryScreen(
    viewModel: HistoryViewModel = hiltViewModel(),
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()

    LaunchedEffect(Unit) {
        viewModel.refresh()
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = Spacing.xl, end = Spacing.sm, top = Spacing.lg, bottom = Spacing.xs),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = stringResource(R.string.history_title),
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f),
            )
            IconButton(
                onClick = viewModel::refresh,
                enabled = !uiState.loadingInitial && !uiState.loadingMore,
            ) {
                Icon(
                    imageVector = Icons.Rounded.Refresh,
                    contentDescription = stringResource(R.string.action_refresh),
                )
            }
        }

        when {
            uiState.loadingInitial && uiState.items.isEmpty() -> {
                LoadingIndicator(
                    text = stringResource(R.string.history_loading),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = Spacing.xxl),
                )
            }

            uiState.items.isEmpty() -> {
                val error = uiState.errorRes
                EmptyState(
                    icon = Icons.Rounded.History,
                    title = stringResource(R.string.history_empty_title),
                    message = if (error != null) {
                        stringResource(error)
                    } else {
                        stringResource(R.string.history_empty_body)
                    },
                    actionLabel = if (error != null) stringResource(R.string.action_retry) else null,
                    onAction = if (error != null) viewModel::refresh else null,
                    modifier = Modifier.padding(top = Spacing.xl),
                )
            }

            else -> {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(
                        start = Spacing.xl,
                        end = Spacing.xl,
                        top = Spacing.sm,
                        bottom = Spacing.xxl,
                    ),
                    verticalArrangement = Arrangement.spacedBy(Spacing.md),
                ) {
                    if (uiState.fromCache) {
                        item(key = "cache_banner") {
                            InfoBanner(
                                message = stringResource(uiState.warningRes ?: R.string.history_cached_banner),
                                icon = Icons.Rounded.CloudOff,
                                containerColor = MaterialTheme.colorScheme.tertiaryContainer,
                                contentColor = MaterialTheme.colorScheme.onTertiaryContainer,
                            )
                        }
                    }
                    if (uiState.errorRes != null) {
                        item(key = "error_banner") {
                            ErrorBanner(
                                message = stringResource(uiState.errorRes!!),
                                onRetry = viewModel::refresh,
                                retryLabel = stringResource(R.string.action_retry),
                            )
                        }
                    }
                    items(uiState.items, key = { it.sessionId }) { session ->
                        SessionCard(
                            session = session,
                            onClick = { viewModel.select(session) },
                        )
                    }
                    item(key = "footer") {
                        if (uiState.hasMore) {
                            SecondaryButton(
                                text = stringResource(R.string.history_load_more),
                                onClick = viewModel::loadMore,
                                loading = uiState.loadingMore,
                                enabled = !uiState.loadingMore,
                                modifier = Modifier.padding(top = Spacing.xs),
                            )
                        } else {
                            Text(
                                text = stringResource(R.string.history_no_more),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                textAlign = TextAlign.Center,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = Spacing.md),
                            )
                        }
                    }
                }
            }
        }
    }

    val selected = uiState.selected
    if (selected != null) {
        SessionDetailsDialog(
            session = selected,
            onDismiss = { viewModel.select(null) },
        )
    }
}

@Composable
private fun SessionCard(
    session: TrackingSession,
    onClick: () -> Unit,
) {
    val locale = Locale.getDefault()
    val durationMs = session.durationMs
        ?: session.endedAtMs?.let { (it - session.startedAtMs).coerceAtLeast(0L) }
    Surface(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.65f)),
        shadowElevation = 1.dp,
    ) {
        Row(
            modifier = Modifier.padding(Spacing.md),
            verticalAlignment = Alignment.Top,
        ) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(MaterialTheme.colorScheme.primaryContainer),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.LocalShipping,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onPrimaryContainer,
                    modifier = Modifier.size(22.dp),
                )
            }
            Spacer(Modifier.width(Spacing.md))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = platformLabel(session.platform),
                    style = MaterialTheme.typography.titleMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    text = formatDateTime(session.startedAtMs, locale),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(Spacing.xs))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Rounded.Timer,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(14.dp),
                    )
                    Spacer(Modifier.width(4.dp))
                    Text(
                        text = if (durationMs != null) formatDuration(durationMs) else "—",
                        style = MaterialTheme.typography.bodySmall,
                    )
                    Spacer(Modifier.width(Spacing.md))
                    Icon(
                        imageVector = Icons.Rounded.Straighten,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(14.dp),
                    )
                    Spacer(Modifier.width(4.dp))
                    Text(
                        text = formatDistance(session.distanceMeters),
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
            Spacer(Modifier.width(Spacing.sm))
            val (container, content) = when (session.syncStatus) {
                SessionSyncStatus.SYNCED -> BrandGreen.copy(alpha = 0.15f) to BrandGreen
                SessionSyncStatus.PENDING_SYNC -> BrandAmber.copy(alpha = 0.2f) to BrandAmberDark
                SessionSyncStatus.LOCAL_ONLY -> MaterialTheme.colorScheme.surfaceVariant to MaterialTheme.colorScheme.onSurfaceVariant
            }
            StatusPill(
                text = syncStatusLabel(session.syncStatus),
                containerColor = container,
                contentColor = content,
            )
        }
    }
}

@Composable
private fun SessionDetailsDialog(
    session: TrackingSession,
    onDismiss: () -> Unit,
) {
    val locale = Locale.getDefault()
    val durationMs = session.durationMs
        ?: session.endedAtMs?.let { (it - session.startedAtMs).coerceAtLeast(0L) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.history_details_title)) },
        text = {
            Column(
                modifier = Modifier
                    .heightIn(max = 420.dp)
                    .verticalScroll(rememberScrollState()),
            ) {
                InfoRow(
                    icon = Icons.Rounded.Tag,
                    label = stringResource(R.string.history_detail_session_id),
                    value = session.sessionId,
                )
                InfoRow(
                    icon = Icons.Rounded.LocalShipping,
                    label = stringResource(R.string.history_detail_platform),
                    value = platformLabel(session.platform),
                )
                InfoRow(
                    icon = Icons.Rounded.Sync,
                    label = stringResource(R.string.history_detail_status),
                    value = syncStatusLabel(session.syncStatus),
                )
                InfoRow(
                    icon = Icons.Rounded.PlayArrow,
                    label = stringResource(R.string.history_detail_started),
                    value = formatDateTime(session.startedAtMs, locale),
                )
                InfoRow(
                    icon = Icons.Rounded.StopCircle,
                    label = stringResource(R.string.history_detail_ended),
                    value = session.endedAtMs?.let { formatDateTime(it, locale) } ?: "—",
                )
                InfoRow(
                    icon = Icons.Rounded.Timer,
                    label = stringResource(R.string.history_detail_duration),
                    value = if (durationMs != null) formatDuration(durationMs) else "—",
                )
                InfoRow(
                    icon = Icons.Rounded.Straighten,
                    label = stringResource(R.string.history_detail_distance),
                    value = formatDistance(session.distanceMeters),
                )
                InfoRow(
                    icon = Icons.Rounded.Person,
                    label = stringResource(R.string.history_detail_courier),
                    value = session.courierId ?: "—",
                )
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_close)) }
        },
    )
}
