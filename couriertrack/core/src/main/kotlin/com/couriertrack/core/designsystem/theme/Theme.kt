package com.couriertrack.core.designsystem.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.couriertrack.domain.model.ThemeMode

private val LightColors = lightColorScheme(
    primary = BrandTeal,
    onPrimary = LightSurface,
    primaryContainer = BrandTealContainer,
    onPrimaryContainer = Color(0xFF00201C),
    secondary = BrandNavy,
    onSecondary = LightSurface,
    secondaryContainer = Color(0xFFDCE7F5),
    onSecondaryContainer = Color(0xFF0A1B30),
    tertiary = BrandAmberDark,
    onTertiary = LightSurface,
    tertiaryContainer = BrandAmberContainer,
    onTertiaryContainer = Color(0xFF3B2400),
    background = LightBackground,
    onBackground = LightOnSurface,
    surface = LightSurface,
    onSurface = LightOnSurface,
    surfaceVariant = LightSurfaceVariant,
    onSurfaceVariant = LightOnSurfaceVariant,
    outline = LightOutline,
    outlineVariant = LightOutlineVariant,
    error = BrandRed,
    onError = LightSurface,
    errorContainer = BrandRedContainer,
    onErrorContainer = Color(0xFF5F1414),
)

private val DarkColors = darkColorScheme(
    primary = BrandTealBright,
    onPrimary = Color(0xFF003731),
    primaryContainer = BrandTealDarkContainer,
    onPrimaryContainer = Color(0xFFB4F2E8),
    secondary = Color(0xFFA9C7FF),
    onSecondary = Color(0xFF0B2B4F),
    secondaryContainer = Color(0xFF1E3A5F),
    onSecondaryContainer = Color(0xFFD6E4FF),
    tertiary = Color(0xFFF5C06B),
    onTertiary = Color(0xFF422C00),
    tertiaryContainer = Color(0xFF5E4100),
    onTertiaryContainer = Color(0xFFFFE0AA),
    background = DarkBackground,
    onBackground = DarkOnSurface,
    surface = DarkSurface,
    onSurface = DarkOnSurface,
    surfaceVariant = DarkSurfaceVariant,
    onSurfaceVariant = DarkOnSurfaceVariant,
    outline = DarkOutline,
    outlineVariant = DarkOutlineVariant,
    error = Color(0xFFFFB4AB),
    onError = Color(0xFF690005),
    errorContainer = Color(0xFF7A1B1B),
    onErrorContainer = Color(0xFFFFDAD6),
)

val CourierShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp),
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(14.dp),
    large = RoundedCornerShape(20.dp),
    extraLarge = RoundedCornerShape(28.dp),
)

@Composable
fun CourierTrackTheme(
    themeMode: ThemeMode = ThemeMode.SYSTEM,
    content: @Composable () -> Unit,
) {
    val darkTheme = when (themeMode) {
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
        ThemeMode.LIGHT -> false
        ThemeMode.DARK -> true
    }
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        typography = CourierTypography,
        shapes = CourierShapes,
        content = content,
    )
}
