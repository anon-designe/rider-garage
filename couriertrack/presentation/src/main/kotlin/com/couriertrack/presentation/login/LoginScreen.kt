package com.couriertrack.presentation.login

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Badge
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Login
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.couriertrack.core.designsystem.components.AppTextField
import com.couriertrack.core.designsystem.components.CourierTrackLogo
import com.couriertrack.core.designsystem.components.ErrorBanner
import com.couriertrack.core.designsystem.components.InfoBanner
import com.couriertrack.core.designsystem.components.PrimaryButton
import com.couriertrack.core.designsystem.components.SectionCard
import com.couriertrack.core.designsystem.theme.Spacing
import com.couriertrack.presentation.R

@Composable
fun LoginScreen(
    onLoggedIn: () -> Unit,
    viewModel: LoginViewModel = hiltViewModel(),
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val keyboardController = LocalSoftwareKeyboardController.current
    val appIdMode = uiState.mode == LoginMode.APP_ID

    LaunchedEffect(uiState.authenticated) {
        if (uiState.authenticated) onLoggedIn()
    }

    if (uiState.showForgotPasswordDialog) {
        AlertDialog(
            onDismissRequest = viewModel::dismissForgotPasswordDialog,
            title = { Text(stringResource(R.string.login_forgot_title)) },
            text = { Text(stringResource(R.string.login_forgot_body)) },
            confirmButton = {
                TextButton(onClick = viewModel::dismissForgotPasswordDialog) {
                    Text(stringResource(R.string.login_close))
                }
            },
        )
    }

    if (uiState.showServerDialog) {
        AlertDialog(
            onDismissRequest = viewModel::onDismissServerDialog,
            title = { Text(stringResource(R.string.settings_section_connection_debug)) },
            text = {
                Column {
                    Text(
                        text = stringResource(R.string.settings_api_base_url_desc),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(Spacing.md))
                    AppTextField(
                        value = uiState.serverInput,
                        onValueChange = viewModel::onServerInputChange,
                        label = stringResource(R.string.settings_api_base_url_label),
                        leadingIcon = Icons.Rounded.Link,
                        enabled = !uiState.loading,
                        isError = uiState.serverError,
                        supportingText = if (uiState.serverError) {
                            stringResource(R.string.settings_api_base_url_invalid)
                        } else {
                            null
                        },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { viewModel.onSaveServer() }),
                    )
                    Spacer(Modifier.height(Spacing.xs))
                    TextButton(
                        onClick = viewModel::onResetServer,
                        enabled = !uiState.loading,
                    ) {
                        Text(stringResource(R.string.action_reset))
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = viewModel::onSaveServer, enabled = !uiState.loading) {
                    Text(stringResource(R.string.action_save))
                }
            },
            dismissButton = {
                TextButton(onClick = viewModel::onDismissServerDialog) {
                    Text(stringResource(R.string.action_cancel))
                }
            },
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .systemBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = Spacing.xxl, vertical = Spacing.xxl),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Spacer(Modifier.height(Spacing.xl))
        CourierTrackLogo(size = 76.dp)
        Spacer(Modifier.height(Spacing.lg))
        Text(
            text = stringResource(if (appIdMode) R.string.login_link_title else R.string.login_welcome),
            style = MaterialTheme.typography.headlineMedium,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(Spacing.xs))
        Text(
            text = stringResource(if (appIdMode) R.string.login_link_subtitle else R.string.login_subtitle),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(Spacing.xl))

        SectionCard(contentPadding = androidx.compose.foundation.layout.PaddingValues(Spacing.xl)) {
            if (appIdMode) {
                AppTextField(
                    value = uiState.appId,
                    onValueChange = viewModel::onAppIdChange,
                    label = stringResource(R.string.login_app_id_label),
                    placeholder = stringResource(R.string.login_app_id_placeholder),
                    supportingText = stringResource(R.string.login_app_id_helper),
                    leadingIcon = Icons.Rounded.Badge,
                    enabled = !uiState.loading,
                    isError = uiState.errorRes != null,
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = {
                        keyboardController?.hide()
                        viewModel.submitAppId()
                    }),
                )
                Spacer(Modifier.height(Spacing.md))
                InfoBanner(
                    message = stringResource(R.string.login_auto_note),
                    icon = Icons.Rounded.Badge,
                )
                if (uiState.errorRes != null) {
                    Spacer(Modifier.height(Spacing.sm))
                    ErrorBanner(message = stringResource(uiState.errorRes!!))
                }
                Spacer(Modifier.height(Spacing.lg))
                PrimaryButton(
                    text = stringResource(R.string.login_pair_button),
                    onClick = {
                        keyboardController?.hide()
                        viewModel.submitAppId()
                    },
                    loading = uiState.loading,
                    enabled = !uiState.loading,
                    leadingIcon = Icons.Rounded.Link,
                )
            } else {
                AppTextField(
                    value = uiState.identifier,
                    onValueChange = viewModel::onIdentifierChange,
                    label = stringResource(R.string.login_identifier_label),
                    leadingIcon = Icons.Rounded.Person,
                    enabled = !uiState.loading,
                    isError = uiState.errorRes != null,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                )
                Spacer(Modifier.height(Spacing.md))
                AppTextField(
                    value = uiState.password,
                    onValueChange = viewModel::onPasswordChange,
                    label = stringResource(R.string.login_password_label),
                    leadingIcon = Icons.Rounded.Lock,
                    enabled = !uiState.loading,
                    isError = uiState.errorRes != null,
                    singleLine = true,
                    visualTransformation = if (uiState.passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = {
                        IconButton(onClick = viewModel::togglePasswordVisibility) {
                            Icon(
                                imageVector = if (uiState.passwordVisible) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                contentDescription = null,
                            )
                        }
                    },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = {
                        keyboardController?.hide()
                        viewModel.submit()
                    }),
                )
                Spacer(Modifier.height(Spacing.xs))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.clickable(enabled = !uiState.loading) {
                            viewModel.onRememberMeChange(!uiState.rememberMe)
                        },
                    ) {
                        Checkbox(
                            checked = uiState.rememberMe,
                            onCheckedChange = viewModel::onRememberMeChange,
                            enabled = !uiState.loading,
                        )
                        Text(
                            text = stringResource(R.string.login_remember_me),
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                    TextButton(
                        onClick = viewModel::onForgotPasswordClick,
                        enabled = !uiState.loading,
                    ) {
                        Text(
                            text = stringResource(R.string.login_forgot_password),
                            style = MaterialTheme.typography.labelMedium,
                        )
                    }
                }
                if (uiState.errorRes != null) {
                    Spacer(Modifier.height(Spacing.sm))
                    ErrorBanner(message = stringResource(uiState.errorRes!!))
                }
                Spacer(Modifier.height(Spacing.lg))
                PrimaryButton(
                    text = stringResource(R.string.login_button),
                    onClick = {
                        keyboardController?.hide()
                        viewModel.submit()
                    },
                    loading = uiState.loading,
                    enabled = !uiState.loading,
                    leadingIcon = Icons.Rounded.Login,
                )
            }
        }

        Spacer(Modifier.height(Spacing.sm))
        TextButton(
            onClick = viewModel::toggleMode,
            enabled = !uiState.loading,
        ) {
            Text(
                text = stringResource(if (appIdMode) R.string.login_switch_to_password else R.string.login_switch_to_app_id),
                style = MaterialTheme.typography.labelLarge,
                textAlign = TextAlign.Center,
            )
        }

        Spacer(Modifier.height(Spacing.sm))
        Text(
            text = stringResource(if (appIdMode) R.string.login_footer_privacy_auto else R.string.login_footer_privacy),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(horizontal = Spacing.lg),
        )
        if (uiState.isDebugBuild && uiState.activeBaseUrl.isNotBlank()) {
            Spacer(Modifier.height(Spacing.xs))
            TextButton(
                onClick = viewModel::onOpenServerDialog,
                enabled = !uiState.loading,
            ) {
                Icon(
                    imageVector = Icons.Rounded.Link,
                    contentDescription = null,
                    modifier = Modifier.size(16.dp),
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    text = stringResource(R.string.login_debug_server, uiState.activeBaseUrl),
                    style = MaterialTheme.typography.labelMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
