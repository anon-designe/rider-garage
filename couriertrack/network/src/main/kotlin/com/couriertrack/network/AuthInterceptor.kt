package com.couriertrack.network

import okhttp3.Interceptor
import okhttp3.Response

/** Adds the bearer token to business API calls. Auth endpoints are left untouched. */
class AuthInterceptor(private val tokenProvider: TokenProvider) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val path = request.url.encodedPath
        if (AuthEndpoints.isAuthFlowPath(path) || request.header("Authorization") != null) {
            return chain.proceed(request)
        }
        val token = tokenProvider.accessToken()?.takeIf { it.isNotBlank() }
        val newRequest = if (token != null) {
            request.newBuilder().header("Authorization", "Bearer $token").build()
        } else {
            request
        }
        return chain.proceed(newRequest)
    }
}
