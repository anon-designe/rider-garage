package com.couriertrack.presentation.settings

import androidx.annotation.StringRes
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.Badge
import androidx.compose.material.icons.rounded.BatteryAlert
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.BatteryChargingFull
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Email
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.Logout
import androidx.compose.material.icons.rounded.Palette
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material.icons.rounded.PrivacyTip
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Timer
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.couriertrack.core.designsystem.components.AppTextField
import com.couriertrack.core.designsystem.components.DangerButton
import com.couriertrack.core.designsystem.components.InfoRow
import com.couriertrack.core.designsystem.components.PrimaryButton
import com.couriertrack.core.designsystem.components.SecondaryButton
import com.couriertrack.core.designsystem.components.SectionCard
import com.couriertrack.core.designsystem.theme.BrandAmber
import com.couriertrack.core.designsystem.theme.BrandGreen
import com.couriertrack.core.designsystem.theme.Spacing
import com.couriertrack.domain.model.AppLanguage
import com.couriertrack.domain.model.ThemeMode
import com.couriertrack.presentation.R
import com.couriertrack.presentation.util.openBatteryOptimizationSettings
import com.couriertrack.presentation.util.platformLabel

@Composable
fun SettingsScreen(
    onLoggedOut: () -> Unit,
    viewModel: SettingsViewModel = hiltViewModel(),
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val snackbarHostState = remember { SnackbarHostState() }
    var showPrivacy by remember { mutableStateOf(false) }
    var showTerms by remember { mutableStateOf(false) }

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) viewModel.refreshBatteryOptimizationState()
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    LaunchedEffect(Unit) {
        viewModel.events.collect { event ->
            when (event) {
                SettingsEvent.LoggedOut -> onLoggedOut()
                is SettingsEvent.ShowMessage -> snackbarHostState.showSnackbar(context.getString(event.messageRes))
            }
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Spacing.xl, vertical = Spacing.lg),
            verticalArrangement = Arrangement.spacedBy(Spacing.lg),
        ) {
            Text(
                text = stringResource(R.string.settings_title),
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold,
            )

            // --- Language & appearance ---
            SectionCard {
                SectionTitle(icon = Icons.Rounded.Language, text = stringResource(R.string.settings_section_appearance))
                Spacer(Modifier.height(Spacing.md))
                Text(
                    text = stringResource(R.string.settings_language),
                    style = MaterialTheme.typography.titleSmall,
                )
                Spacer(Modifier.height(Spacing.sm))
                Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                    AppLanguage.entries.forEach { language ->
                        ChoiceChip(
                            label = stringResource(languageLabelRes(language)),
                            selected = uiState.settings.language == language,
                            onClick = { viewModel.setLanguage(language) },
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
                Spacer(Modifier.height(Spacing.lg))
                Text(
                    text = stringResource(R.string.settings_theme),
                    style = MaterialTheme.typography.titleSmall,
                )
                Spacer(Modifier.height(Spacing.sm))
                Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                    ThemeMode.entries.forEach { theme ->
                        ChoiceChip(
                            label = stringResource(themeLabelRes(theme)),
                            selected = uiState.settings.theme == theme,
                            onClick = { viewModel.setTheme(theme) },
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }

            // --- Tracking ---
            SectionCard {
                SectionTitle(icon = Icons.Rounded.Timer, text = stringResource(R.string.settings_section_tracking))
                Spacer(Modifier.height(Spacing.lg))
                StepperSetting(
                    title = stringResource(R.string.settings_interval_title),
                    valueText = stringResource(R.string.settings_interval_value, uiState.settings.intervalSeconds),
                    description = stringResource(R.string.settings_interval_desc),
                    decreaseEnabled = uiState.settings.intervalSeconds > MIN_INTERVAL,
                    increaseEnabled = uiState.settings.intervalSeconds < MAX_INTERVAL,
                    onDecrease = viewModel::decreaseInterval,
                    onIncrease = viewModel::increaseInterval,
                )
                HorizontalDivider(
                    modifier = Modifier.padding(vertical = Spacing.lg),
                    color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f),
                )
                StepperSetting(
                    title = stringResource(R.string.settings_accuracy_title),
                    valueText = stringResource(R.string.settings_accuracy_value, uiState.settings.minAccuracyMeters),
                    description = stringResource(R.string.settings_accuracy_desc),
                    decreaseEnabled = uiState.settings.minAccuracyMeters > MIN_ACCURACY,
                    increaseEnabled = uiState.settings.minAccuracyMeters < MAX_ACCURACY,
                    onDecrease = viewModel::decreaseAccuracyThreshold,
                    onIncrease = viewModel::increaseAccuracyThreshold,
                )
            }

            // --- Auto-tracking (App-ID linked profiles only) ---
            if (uiState.autoMode) {
                SectionCard {
                    SectionTitle(icon = Icons.Rounded.Bolt, text = stringResource(R.string.settings_section_auto))
                    Spacer(Modifier.height(Spacing.md))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.settings_auto_toggle_title),
                                style = MaterialTheme.typography.titleSmall,
                            )
                            Spacer(Modifier.height(Spacing.xxs))
                            Text(
                                text = stringResource(R.string.settings_auto_toggle_desc),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Spacer(Modifier.width(Spacing.md))
                        Switch(
                            checked = uiState.settings.autoTrackingEnabled,
                            onCheckedChange = viewModel::setAutoTrackingEnabled,
                        )
                    }
                    Spacer(Modifier.height(Spacing.md))
                    val appId = uiState.profile?.appId
                    if (!appId.isNullOrBlank()) {
                        InfoRow(
                            icon = Icons.Rounded.Badge,
                            label = stringResource(R.string.settings_app_id),
                            value = appId,
                        )
                    }
                    if (uiState.settings.autoTrackingEnabled) {
                        Text(
                            text = stringResource(
                                if (uiState.autoStatus.serviceRunning) {
                                    R.string.settings_auto_armed
                                } else {
                                    R.string.settings_auto_not_armed
                                },
                            ),
                            style = MaterialTheme.typography.bodySmall,
                            color = if (uiState.autoStatus.serviceRunning) {
                                BrandGreen
                            } else {
                                MaterialTheme.colorScheme.onSurfaceVariant
                            },
                        )
                        Spacer(Modifier.height(Spacing.xs))
                        val activePlatform = uiState.autoStatus.activePlatform.takeIf { uiState.autoStatus.workActive }
                        Text(
                            text = if (activePlatform != null) {
                                stringResource(R.string.settings_auto_work, platformLabel(activePlatform))
                            } else {
                                stringResource(R.string.settings_auto_waiting)
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Spacer(Modifier.height(Spacing.sm))
                        Text(
                            text = stringResource(R.string.settings_auto_note),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }

            // --- Account ---
            SectionCard {
                SectionTitle(icon = Icons.Rounded.Person, text = stringResource(R.string.settings_section_account))
                Spacer(Modifier.height(Spacing.sm))
                val profile = uiState.profile
                InfoRow(
                    icon = Icons.Rounded.Badge,
                    label = stringResource(R.string.settings_courier_id),
                    value = profile?.id?.takeIf { it.isNotBlank() } ?: "—",
                )
                val email = profile?.email
                if (!email.isNullOrBlank()) {
                    InfoRow(
                        icon = Icons.Rounded.Email,
                        label = stringResource(R.string.settings_email),
                        value = email,
                    )
                }
                val phone = profile?.phone
                if (!phone.isNullOrBlank()) {
                    InfoRow(
                        icon = Icons.Rounded.Phone,
                        label = stringResource(R.string.settings_phone),
                        value = phone,
                    )
                }
                Spacer(Modifier.height(Spacing.md))
                DangerButton(
                    text = stringResource(R.string.settings_logout),
                    onClick = viewModel::logout,
                    loading = uiState.loggingOut,
                    enabled = !uiState.loggingOut,
                    leadingIcon = Icons.Rounded.Logout,
                )
                if (uiState.hasActiveSession) {
                    Spacer(Modifier.height(Spacing.sm))
                    if (uiState.autoMode) {
                        if (uiState.settings.autoTrackingEnabled) {
                            Text(
                                text = stringResource(R.string.settings_logout_auto_note),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    } else {
                        Text(
                            text = stringResource(R.string.settings_logout_blocked_hint),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.error,
                        )
                    }
                }
            }

            // --- Device & battery ---
            SectionCard {
                SectionTitle(icon = Icons.Rounded.BatteryAlert, text = stringResource(R.string.settings_section_device))
                Spacer(Modifier.height(Spacing.md))
                Row(verticalAlignment = Alignment.Top) {
                    Icon(
                        imageVector = if (uiState.batteryOptimizationIgnored) {
                            Icons.Rounded.BatteryChargingFull
                        } else {
                            Icons.Rounded.BatteryAlert
                        },
                        contentDescription = null,
                        tint = if (uiState.batteryOptimizationIgnored) BrandGreen else BrandAmber,
                        modifier = Modifier.size(22.dp),
                    )
                    Spacer(Modifier.width(Spacing.sm))
                    Text(
                        text = stringResource(
                            if (uiState.batteryOptimizationIgnored) {
                                R.string.settings_battery_unrestricted
                            } else {
                                R.string.settings_battery_optimized
                            },
                        ),
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.weight(1f),
                    )
                }
                Spacer(Modifier.height(Spacing.md))
                SecondaryButton(
                    text = stringResource(R.string.settings_battery_open),
                    onClick = { openBatteryOptimizationSettings(context) },
                    leadingIcon = Icons.Rounded.Settings,
                )
                Spacer(Modifier.height(Spacing.lg))
                Text(
                    text = stringResource(R.string.settings_battery_guidance_title),
                    style = MaterialTheme.typography.titleSmall,
                )
                Spacer(Modifier.height(Spacing.xs))
                Text(
                    text = stringResource(R.string.settings_battery_guidance_body),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            // --- Connection override (debug builds only) ---
            if (uiState.isDebugBuild) {
                val keyboardController = LocalSoftwareKeyboardController.current
                var baseUrlInput by remember(uiState.baseUrlOverride, uiState.defaultBaseUrl) {
                    mutableStateOf(uiState.baseUrlOverride ?: uiState.defaultBaseUrl)
                }
                SectionCard {
                    SectionTitle(icon = Icons.Rounded.Link, text = stringResource(R.string.settings_section_connection_debug))
                    Spacer(Modifier.height(Spacing.sm))
                    Text(
                        text = stringResource(R.string.settings_api_base_url_desc),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(Spacing.md))
                    AppTextField(
                        value = baseUrlInput,
                        onValueChange = { baseUrlInput = it },
                        label = stringResource(R.string.settings_api_base_url_label),
                        placeholder = uiState.defaultBaseUrl,
                        leadingIcon = Icons.Rounded.Link,
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Uri,
                            imeAction = ImeAction.Done,
                        ),
                        keyboardActions = KeyboardActions(onDone = {
                            keyboardController?.hide()
                            viewModel.saveDebugBaseUrl(baseUrlInput)
                        }),
                    )
                    Spacer(Modifier.height(Spacing.xs))
                    Text(
                        text = stringResource(
                            if (uiState.baseUrlOverride != null) {
                                R.string.settings_api_base_url_active_override
                            } else {
                                R.string.settings_api_base_url_active_default
                            },
                            uiState.baseUrlOverride ?: uiState.defaultBaseUrl,
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.primary,
                    )
                    Spacer(Modifier.height(Spacing.md))
                    Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                        PrimaryButton(
                            text = stringResource(R.string.action_save),
                            onClick = {
                                keyboardController?.hide()
                                viewModel.saveDebugBaseUrl(baseUrlInput)
                            },
                            modifier = Modifier.weight(1f),
                        )
                        SecondaryButton(
                            text = stringResource(R.string.action_reset),
                            onClick = { viewModel.resetDebugBaseUrl() },
                            enabled = uiState.baseUrlOverride != null,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }

            // --- About & legal ---
            SectionCard {
                SectionTitle(icon = Icons.Rounded.Info, text = stringResource(R.string.settings_section_about))
                Spacer(Modifier.height(Spacing.sm))
                Text(
                    text = stringResource(R.string.settings_version, uiState.appVersion),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(Spacing.xs))
                LegalRow(
                    icon = Icons.Rounded.PrivacyTip,
                    text = stringResource(R.string.settings_privacy),
                    onClick = { showPrivacy = true },
                )
                LegalRow(
                    icon = Icons.Rounded.Description,
                    text = stringResource(R.string.settings_terms),
                    onClick = { showTerms = true },
                )
            }

            Spacer(Modifier.height(Spacing.sm))
        }

        SnackbarHost(
            hostState = snackbarHostState,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(Spacing.lg),
        )
    }

    if (showPrivacy) {
        LegalDialog(
            title = stringResource(R.string.settings_privacy),
            body = stringResource(R.string.privacy_dialog_body),
            onDismiss = { showPrivacy = false },
        )
    }
    if (showTerms) {
        LegalDialog(
            title = stringResource(R.string.settings_terms),
            body = stringResource(R.string.terms_dialog_body),
            onDismiss = { showTerms = false },
        )
    }
}

@Composable
private fun SectionTitle(icon: ImageVector, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.primary,
            modifier = Modifier.size(20.dp),
        )
        Spacer(Modifier.width(Spacing.sm))
        Text(text = text, style = MaterialTheme.typography.titleMedium)
    }
}

@Composable
private fun ChoiceChip(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        onClick = onClick,
        modifier = modifier.height(42.dp),
        shape = RoundedCornerShape(12.dp),
        color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f),
        contentColor = if (selected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
        border = if (selected) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.7f)),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(horizontal = Spacing.xs),
            )
        }
    }
}

@Composable
private fun StepperSetting(
    title: String,
    valueText: String,
    description: String,
    decreaseEnabled: Boolean,
    increaseEnabled: Boolean,
    onDecrease: () -> Unit,
    onIncrease: () -> Unit,
) {
    Column {
        Text(text = title, style = MaterialTheme.typography.titleSmall)
        Spacer(Modifier.height(Spacing.xxs))
        Text(
            text = description,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(Spacing.md))
        Row(verticalAlignment = Alignment.CenterVertically) {
            FilledTonalIconButton(
                onClick = onDecrease,
                enabled = decreaseEnabled,
                modifier = Modifier.size(40.dp),
            ) {
                Icon(
                    imageVector = Icons.Rounded.Remove,
                    contentDescription = stringResource(R.string.action_decrease),
                    modifier = Modifier.size(20.dp),
                )
            }
            Text(
                text = valueText,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.primary,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(min = 96.dp),
            )
            FilledTonalIconButton(
                onClick = onIncrease,
                enabled = increaseEnabled,
                modifier = Modifier.size(40.dp),
            ) {
                Icon(
                    imageVector = Icons.Rounded.Add,
                    contentDescription = stringResource(R.string.action_increase),
                    modifier = Modifier.size(20.dp),
                )
            }
        }
    }
}

@Composable
private fun LegalRow(
    icon: ImageVector,
    text: String,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = Spacing.xs),
        shape = RoundedCornerShape(12.dp),
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = Spacing.md, vertical = Spacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(20.dp),
            )
            Spacer(Modifier.width(Spacing.sm))
            Text(
                text = text,
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Medium,
                modifier = Modifier.weight(1f),
            )
            Icon(
                imageVector = Icons.Rounded.ChevronRight,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(20.dp),
            )
        }
    }
}

@Composable
private fun LegalDialog(
    title: String,
    body: String,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            Text(
                text = body,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier
                    .heightIn(max = 420.dp)
                    .verticalScroll(rememberScrollState()),
            )
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_close)) }
        },
    )
}

@StringRes
private fun languageLabelRes(language: AppLanguage): Int = when (language) {
    AppLanguage.SYSTEM -> R.string.language_system
    AppLanguage.ENGLISH -> R.string.language_english
    AppLanguage.ARABIC -> R.string.language_arabic
}

@StringRes
private fun themeLabelRes(theme: ThemeMode): Int = when (theme) {
    ThemeMode.SYSTEM -> R.string.theme_system
    ThemeMode.LIGHT -> R.string.theme_light
    ThemeMode.DARK -> R.string.theme_dark
}

private const val MIN_INTERVAL = 5
private const val MAX_INTERVAL = 60
private const val MIN_ACCURACY = 10
private const val MAX_ACCURACY = 500
