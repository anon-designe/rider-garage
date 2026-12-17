package com.couriertrack.network.api

import com.couriertrack.network.dto.AutoLinkRequestDto
import com.couriertrack.network.dto.EndSessionRequestDto
import com.couriertrack.network.dto.LocationRequestDto
import com.couriertrack.network.dto.LoginRequestDto
import com.couriertrack.network.dto.LoginResponseDto
import com.couriertrack.network.dto.PairRequestDto
import com.couriertrack.network.dto.RefreshRequestDto
import com.couriertrack.network.dto.StartSessionRequestDto
import com.google.gson.JsonElement
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Query

/**
 * PROVISIONAL backend endpoints (see docs/API_CONTRACT.md).
 *
 * Relative paths keep any base-path prefix configured in COURIERTRACK_API_BASE_URL.
 * History, start, location and end responses are parsed tolerantly from [JsonElement]
 * because the exact response envelope is not confirmed yet.
 */
interface CourierTrackApi {

    @POST("api/auth/login")
    suspend fun login(@Body body: LoginRequestDto): Response<LoginResponseDto>

    /** PROVISIONAL: links the device to the Rider Garage driver matching this App ID. */
    @POST("api/auth/pair")
    suspend fun pair(@Body body: PairRequestDto): Response<LoginResponseDto>

    /** Zero-touch: links this device to the courier configured as the auto-link default. */
    @POST("api/auth/auto")
    suspend fun autoLink(@Body body: AutoLinkRequestDto): Response<LoginResponseDto>

    @POST("api/auth/refresh")
    suspend fun refresh(@Body body: RefreshRequestDto): Response<LoginResponseDto>

    @POST("api/tracking/sessions/start")
    suspend fun startSession(@Body body: StartSessionRequestDto): Response<JsonElement>

    @POST("api/tracking/location")
    suspend fun sendLocation(@Body body: LocationRequestDto): Response<JsonElement>

    @POST("api/tracking/sessions/end")
    suspend fun endSession(@Body body: EndSessionRequestDto): Response<JsonElement>

    @GET("api/tracking/sessions")
    suspend fun getSessions(
        @Query("page") page: Int,
        @Query("page_size") pageSize: Int,
    ): Response<JsonElement>
}
