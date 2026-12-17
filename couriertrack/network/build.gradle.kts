plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.ksp)
    alias(libs.plugins.hilt)
}

// Base URL configuration (see docs/API_CONTRACT.md):
//  - Both build types default to the hosted HTTPS backend deployed with the Rider Garage
//    website on Vercel (https://rider-garage-anon-s-projects4.vercel.app/), so the APK works anywhere with no
//    PC/laptop server running. Override with -PCOURIERTRACK_API_BASE_URL=https://...
//  - Debug builds can also point at a local/LAN backend for development with
//    -PCOURIERTRACK_DEBUG_API_BASE_URL=http://10.0.2.2:8787/ or at runtime from
//    Settings -> Connection (debug). Release builds require HTTPS.
val productionBaseUrl = "https://rider-garage-anon-s-projects4.vercel.app/"
val apiBaseUrlOverride = providers.gradleProperty("COURIERTRACK_API_BASE_URL").orNull?.trim()?.takeIf { it.isNotEmpty() }
val debugApiBaseUrlOverride = providers.gradleProperty("COURIERTRACK_DEBUG_API_BASE_URL").orNull?.trim()?.takeIf { it.isNotEmpty() }

fun buildConfigString(value: String): String =
    "\"${value.replace("\\", "\\\\").replace("\"", "\\\"")}\""

android {
    namespace = "com.couriertrack.network"
    compileSdk = 35

    defaultConfig {
        minSdk = 26
    }

    buildTypes {
        debug {
            val url = debugApiBaseUrlOverride ?: apiBaseUrlOverride ?: productionBaseUrl
            buildConfigField("String", "API_BASE_URL", buildConfigString(url))
        }
        release {
            val url = apiBaseUrlOverride ?: productionBaseUrl
            buildConfigField("String", "API_BASE_URL", buildConfigString(url))
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { buildConfig = true }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    implementation(project(":common"))
    implementation(project(":domain"))
    api(libs.coroutines.core)
    api(libs.retrofit)
    api(libs.retrofit.gson)
    api(libs.okhttp)
    implementation(libs.okhttp.logging)
    api(libs.gson)
    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)
    testImplementation(libs.junit)
    testImplementation(libs.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
}
