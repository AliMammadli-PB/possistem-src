# Android apps

- `personal/` — POSSİSTEM Personal (`az.possistem.waiter`), the staff phone app for the Restoran POS: Kotlin WebView shell + `app/src/main/assets/www` (vanilla JS). Version 1.0.9 (code 10).

Build (JDK 17 + Android SDK, API 35):

    cd apk/personal
    ./gradlew assembleDebug                                   # debug APK
    ANDROID_KEYSTORE_PASSWORD=… ANDROID_KEY_PASSWORD=… ./gradlew assembleRelease -PversionName=1.0.9 -PversionCode=10

The signing keystore and its passwords are not in this repository. Without them only debug builds work, and a self-signed APK cannot update over the published one.

- `corek-owner/` — Çörək POS sahibkar tətbiqi (`az.possistem.corek.owner`). Tətbiq mövcud Possistem hesabı ilə `https://possistem.az/corekpos/mobil/` ünvanını açır.

`bash apk/corek-owner/build.sh <output>` Android SDK, JDK və mövcud Possistem Android imza dəyişənlərindən istifadə edir. Android buraxılışı üçün açar faylını repoya daxil etməyin.
