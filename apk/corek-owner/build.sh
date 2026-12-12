#!/usr/bin/env bash
set -euo pipefail
project=$(cd "$(dirname "$0")" && pwd)
out=${1:?Provide an output folder}
mkdir -p "$out"
out=$(cd "$out" && pwd)
version=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' "$project/AndroidManifest.xml")
: "${version:?Set the Android versionName in the manifest}"
: "${ANDROID_SDK_ROOT:?Set Android SDK path}"
: "${JAVA_HOME:?Set JDK path}"
: "${ANDROID_KEYSTORE_PATH:?Set the Android release keystore path}"
: "${ANDROID_KEY_ALIAS:?Set the Android release key alias}"
: "${ANDROID_KEYSTORE_PASSWORD:?Set the Android release keystore password}"
: "${ANDROID_KEY_PASSWORD:?Set the Android release key password}"
export ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_PASSWORD
tool="$ANDROID_SDK_ROOT/build-tools/${COREK_ANDROID_BUILD_TOOLS:-36.0.0}"
api="$ANDROID_SDK_ROOT/platforms/${COREK_ANDROID_PLATFORM:-android-37.0}/android.jar"
work=$(mktemp -d "$out/.compile.XXXXXX")
mkdir "$work/classes" "$work/dex"
"$tool/aapt2" compile --dir "$project/res" -o "$work/resources.zip"
"$tool/aapt2" link -I "$api" --manifest "$project/AndroidManifest.xml" -R "$work/resources.zip" --auto-add-overlay -o "$work/unsigned.apk"
"$JAVA_HOME/bin/javac" --release 8 -classpath "$api" -d "$work/classes" "$project/src/MainActivity.java"
"$tool/d8" --min-api 23 --lib "$api" --output "$work/dex" "$work/classes/az/possistem/corek/owner/"*.class
python3 - "$work" <<'PY'
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import sys
root = Path(sys.argv[1])
with ZipFile(root / 'unsigned.apk', 'a', ZIP_DEFLATED) as apk:
    apk.write(root / 'dex/classes.dex', 'classes.dex')
PY
"$tool/zipalign" -f 4 "$work/unsigned.apk" "$work/aligned.apk"
"$tool/apksigner" sign --ks "$ANDROID_KEYSTORE_PATH" --ks-key-alias "$ANDROID_KEY_ALIAS" \
  --ks-pass env:ANDROID_KEYSTORE_PASSWORD --key-pass env:ANDROID_KEY_PASSWORD \
  --out "$out/CorekPos-Sahibkar-$version.apk" "$work/aligned.apk"
"$tool/apksigner" verify --verbose "$out/CorekPos-Sahibkar-$version.apk"
