package com.couriertrack.network

import javax.inject.Inject
import javax.inject.Singleton
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.Response

/**
 * Rewrites every request to the runtime debug base URL when one is set (Settings -> Connection
 * (debug)). In release builds [DebugBaseUrlStore.overrideUrl] is always null so requests pass
 * through untouched. Any base-path prefix on the override URL is preserved.
 */
@Singleton
class DynamicBaseUrlInterceptor @Inject constructor(
    private val store: DebugBaseUrlStore,
) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val overrideBase = store.overrideUrl.value?.toHttpUrlOrNull()
            ?: return chain.proceed(request)
        val newUrl = rewrite(request.url, overrideBase)
        return chain.proceed(request.newBuilder().url(newUrl).build())
    }

    companion object {
        /**
         * Replaces scheme/host/port of [original] with those of [overrideBase] and prefixes the
         * override's base path (if any) in front of the original request path.
         */
        fun rewrite(original: HttpUrl, overrideBase: HttpUrl): HttpUrl {
            val basePath = overrideBase.encodedPath.trimEnd('/')
            val newPath = if (basePath.isEmpty()) original.encodedPath else basePath + original.encodedPath
            return original.newBuilder()
                .scheme(overrideBase.scheme)
                .host(overrideBase.host)
                .port(overrideBase.port)
                .encodedPath(newPath)
                .build()
        }
    }
}
