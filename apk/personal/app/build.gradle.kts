plugins { id("com.android.application") }
android {
    namespace = "az.possistem.waiter"
    compileSdk = 37
    defaultConfig {
        applicationId = "az.possistem.waiter"
        minSdk = 26
        targetSdk = 37
        versionCode = providers.gradleProperty("versionCode").orElse("1").get().toInt()
        versionName = providers.gradleProperty("versionName").orElse("1.0.0").get()
        buildConfigField("String", "UPDATE_URL", "\"https://possistem.az/downloads/android/waiter/latest.json\"")
        buildConfigField("String", "RELAY_URL", "\"https://possistem.az/pos/api/waiter-phone/relay\"")
    }
    // Same signing key as the other POSSİSTEM Android apps (see README).
    signingConfigs {
        create("production") {
            val keyPath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (keyPath != null) {
                storeFile = file(keyPath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        // The laboratory APK installs alongside Personal and uses the local relay.
        debug {
            applicationIdSuffix = ".lab"
            versionNameSuffix = "-lab"
            buildConfigField("String", "RELAY_URL", "\"http://10.0.2.2:43743/pos/api/waiter-phone/relay\"")
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            signingConfig = signingConfigs.getByName("production")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    buildFeatures { buildConfig = true }
    testOptions { unitTests.isReturnDefaultValues = true }
}
dependencies {
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.webkit:webkit:1.14.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
