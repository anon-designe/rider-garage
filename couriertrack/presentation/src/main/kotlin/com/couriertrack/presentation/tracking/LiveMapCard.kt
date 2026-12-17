package com.couriertrack.presentation.tracking

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.couriertrack.domain.model.GeoFix
import com.couriertrack.presentation.BuildConfig
import com.couriertrack.presentation.R
import com.couriertrack.presentation.util.formatCoordinate
import com.google.android.gms.maps.CameraUpdateFactory
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.LatLng
import com.google.maps.android.compose.GoogleMap
import com.google.maps.android.compose.MapProperties
import com.google.maps.android.compose.MapUiSettings
import com.google.maps.android.compose.Marker
import com.google.maps.android.compose.MarkerState
import com.google.maps.android.compose.rememberCameraPositionState

/**
 * Displays the live position on Google Maps when MAPS_API_KEY is configured.
 * Without a key (or before the first GPS fix) it shows a branded coordinate preview
 * so the app remains fully usable without any Google Maps configuration.
 */
@Composable
fun LiveMapCard(
    fix: GeoFix?,
    modifier: Modifier = Modifier,
) {
    val hasMapsKey = BuildConfig.MAPS_API_KEY.isNotBlank()
    if (!hasMapsKey || fix == null) {
        MapPreviewBox(fix = fix, modifier = modifier)
        return
    }
    val latLng = LatLng(fix.latitude, fix.longitude)
    val cameraPositionState = rememberCameraPositionState {
        position = CameraPosition.fromLatLngZoom(latLng, 16f)
    }
    LaunchedEffect(latLng.latitude, latLng.longitude) {
        runCatching {
            cameraPositionState.animate(
                CameraUpdateFactory.newLatLngZoom(latLng, 16f),
                durationMs = 600,
            )
        }
    }
    val markerState = remember(latLng) { MarkerState(position = latLng) }
    GoogleMap(
        modifier = modifier
            .fillMaxWidth()
            .height(210.dp)
            .clip(RoundedCornerShape(16.dp)),
        cameraPositionState = cameraPositionState,
        properties = MapProperties(isMyLocationEnabled = false),
        uiSettings = MapUiSettings(
            zoomControlsEnabled = false,
            myLocationButtonEnabled = false,
            compassEnabled = false,
        ),
    ) {
        Marker(
            state = markerState,
            title = stringResource(R.string.tracking_map_title),
        )
    }
}

@Composable
private fun MapPreviewBox(
    fix: GeoFix?,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(200.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(Brush.linearGradient(listOf(Color(0xFF0B1F3A), Color(0xFF0B4F47)))),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.fillMaxSize()) {
            val step = 34.dp.toPx()
            var x = 0f
            while (x <= size.width) {
                drawLine(Color.White.copy(alpha = 0.07f), Offset(x, 0f), Offset(x, size.height), 1f)
                x += step
            }
            var y = 0f
            while (y <= size.height) {
                drawLine(Color.White.copy(alpha = 0.07f), Offset(0f, y), Offset(size.width, y), 1f)
                y += step
            }
            val center = Offset(size.width / 2f, size.height / 2f)
            for (radius in listOf(46.dp.toPx(), 88.dp.toPx(), 132.dp.toPx())) {
                drawCircle(
                    color = Color(0xFF5FD4C4).copy(alpha = 0.16f),
                    radius = radius,
                    center = center,
                    style = androidx.compose.ui.graphics.drawscope.Stroke(width = 1.5f),
                )
            }
        }
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.padding(horizontal = 24.dp),
        ) {
            Icon(
                imageVector = Icons.Rounded.LocationOn,
                contentDescription = null,
                tint = Color(0xFF5FD4C4),
                modifier = Modifier.size(40.dp),
            )
            Spacer(Modifier.height(6.dp))
            Text(
                text = if (fix != null) {
                    "${formatCoordinate(fix.latitude)}, ${formatCoordinate(fix.longitude)}"
                } else {
                    stringResource(R.string.tracking_waiting_title)
                },
                style = MaterialTheme.typography.titleMedium,
                color = Color.White,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = if (fix != null && BuildConfig.MAPS_API_KEY.isBlank()) {
                    stringResource(R.string.tracking_map_placeholder_body)
                } else if (fix == null) {
                    stringResource(R.string.tracking_waiting_body)
                } else {
                    stringResource(R.string.tracking_map_title)
                },
                style = MaterialTheme.typography.bodySmall,
                color = Color.White.copy(alpha = 0.78f),
                textAlign = TextAlign.Center,
            )
        }
    }
}
