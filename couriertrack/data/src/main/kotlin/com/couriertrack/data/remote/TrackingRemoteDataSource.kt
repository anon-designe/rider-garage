package com.couriertrack.data.remote

import com.couriertrack.common.format.Formatters
import com.couriertrack.common.result.AppResult
import com.couriertrack.common.result.map
import com.couriertrack.common.time.TimeProvider
import com.couriertrack.domain.model.DeliveryPlatform
import com.couriertrack.domain.model.GeoFix
import com.couriertrack.domain.model.TrackingSession
import com.couriertrack.network.ApiOperation
import com.couriertrack.network.ApiParsers
import com.couriertrack.network.api.CourierTrackApi
import com.couriertrack.network.dto.EndSessionRequestDto
import com.couriertrack.network.dto.LocationRequestDto
import com.couriertrack.network.dto.StartSessionRequestDto
import com.couriertrack.network.safeApiCall
import javax.inject.Inject
import javax.inject.Singleton

data class RemoteStartSessionInfo(val sessionId: String, val startedAtMs: Long?)

data class RemoteLocationPayload(
    val sessionId: String,
    val courierId: String,
    val platform: DeliveryPlatform,
    val fix: GeoFix,
)

data class RemoteSessionPage(
    val items: List<TrackingSession>,
    val hasMore: Boolean,
    val page: Int,
    val pageSize: Int,
)

/** Abstraction over the backend so the repository can be unit-tested without HTTP. */
interface TrackingRemoteDataSource {
    suspend fun startSession(platform: DeliveryPlatform, deviceId: String): AppResult<RemoteStartSessionInfo>
    suspend fun sendLocation(payload: RemoteLocationPayload): AppResult<Unit>
    suspend fun endSession(sessionId: String): AppResult<Unit>
    suspend fun fetchSessions(page: Int, pageSize: Int): AppResult<RemoteSessionPage>
}

@Singleton
class RetrofitTrackingRemoteDataSource @Inject constructor(
    private val api: CourierTrackApi,
    @Suppress("unused") private val timeProvider: TimeProvider,
) : TrackingRemoteDataSource {

    override suspend fun startSession(platform: DeliveryPlatform, deviceId: String): AppResult<RemoteStartSessionInfo> {
        val response = safeApiCall(ApiOperation.START_SESSION) {
            api.startSession(StartSessionRequestDto(platform = platform.apiValue, deviceId = deviceId))
        }
        return when (response) {
            is AppResult.Failure -> response
            is AppResult.Success -> ApiParsers.parseStartSession(response.data)
                .map { RemoteStartSessionInfo(it.sessionId, it.startedAtMs) }
        }
    }

    override suspend fun sendLocation(payload: RemoteLocationPayload): AppResult<Unit> {
        val fix = payload.fix
        val dto = LocationRequestDto(
            courierId = payload.courierId,
            sessionId = payload.sessionId,
            platform = payload.platform.apiValue,
            latitude = fix.latitude,
            longitude = fix.longitude,
            accuracy = fix.accuracyMeters.toDouble(),
            speed = fix.speedMps?.toDouble(),
            bearing = fix.bearingDeg?.toDouble(),
            altitude = fix.altitudeMeters,
            timestamp = Formatters.epochMillisToIsoUtc(fix.timestampMs),
        )
        val response = safeApiCall(ApiOperation.LOCATION) { api.sendLocation(dto) }
        return when (response) {
            is AppResult.Failure -> response
            is AppResult.Success -> ApiParsers.parseAcknowledgement(response.data, ApiOperation.LOCATION)
        }
    }

    override suspend fun endSession(sessionId: String): AppResult<Unit> {
        val response = safeApiCall(ApiOperation.END_SESSION) {
            api.endSession(EndSessionRequestDto(sessionId))
        }
        return when (response) {
            is AppResult.Failure -> response
            is AppResult.Success -> ApiParsers.parseAcknowledgement(response.data, ApiOperation.END_SESSION)
        }
    }

    override suspend fun fetchSessions(page: Int, pageSize: Int): AppResult<RemoteSessionPage> {
        val response = safeApiCall(ApiOperation.HISTORY) { api.getSessions(page, pageSize) }
        return when (response) {
            is AppResult.Failure -> response
            is AppResult.Success -> ApiParsers.parseSessionHistory(response.data, page, pageSize)
                .map { RemoteSessionPage(it.items, it.hasMore, page, pageSize) }
        }
    }
}
