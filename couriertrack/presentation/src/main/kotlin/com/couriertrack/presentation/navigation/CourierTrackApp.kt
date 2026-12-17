package com.couriertrack.presentation.navigation

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.couriertrack.core.designsystem.theme.CourierTrackTheme
import com.couriertrack.presentation.MainViewModel
import com.couriertrack.presentation.login.LoginScreen
import com.couriertrack.presentation.main.MainScreen
import com.couriertrack.presentation.splash.SplashDestination
import com.couriertrack.presentation.splash.SplashScreen
import com.couriertrack.presentation.tracking.ActiveTrackingScreen

@Composable
fun CourierTrackApp(
    viewModel: MainViewModel = hiltViewModel(),
) {
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val navController = rememberNavController()

    // If the backend rejects the session and the token cannot be refreshed, return to login.
    LaunchedEffect(Unit) {
        viewModel.sessionExpiredEvents.collect {
            navController.navigate(Routes.LOGIN) {
                popUpTo(navController.graph.id) { inclusive = true }
                launchSingleTop = true
            }
        }
    }

    CourierTrackTheme(themeMode = settings.theme) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = MaterialTheme.colorScheme.background,
        ) {
            NavHost(
                navController = navController,
                startDestination = Routes.SPLASH,
            ) {
                composable(Routes.SPLASH) {
                    SplashScreen(
                        onNavigate = { destination ->
                            val route = when (destination) {
                                SplashDestination.Login -> Routes.LOGIN
                                SplashDestination.Dashboard -> Routes.MAIN
                            }
                            navController.navigate(route) {
                                popUpTo(Routes.SPLASH) { inclusive = true }
                            }
                        },
                    )
                }
                composable(Routes.LOGIN) {
                    LoginScreen(
                        onLoggedIn = {
                            navController.navigate(Routes.MAIN) {
                                popUpTo(Routes.LOGIN) { inclusive = true }
                            }
                        },
                    )
                }
                composable(Routes.MAIN) {
                    MainScreen(
                        onOpenActiveTracking = { navController.navigate(Routes.ACTIVE_TRACKING) },
                        onLoggedOut = {
                            navController.navigate(Routes.LOGIN) {
                                popUpTo(navController.graph.id) { inclusive = true }
                                launchSingleTop = true
                            }
                        },
                    )
                }
                composable(Routes.ACTIVE_TRACKING) {
                    ActiveTrackingScreen(
                        onBack = { navController.popBackStack() },
                        onEnded = { navController.popBackStack() },
                    )
                }
            }
        }
    }
}
