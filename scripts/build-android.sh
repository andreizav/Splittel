#!/usr/bin/env bash
# Builds the signed bundle for Google Play. The key and the result stay outside of the repository.
set -euo pipefail
cd "$(dirname "$0")/.."

out="${SPLITTEL_PLAY_DIR:-$HOME/Documents/splittel-play}"
export SPLITTEL_SIGNING_PROPERTIES="${SPLITTEL_SIGNING_PROPERTIES:-$out/key/signing.properties}"
export JAVA_HOME="${SPLITTEL_JAVA_HOME:-/opt/homebrew/opt/openjdk@21}"
export ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
[ -f "$SPLITTEL_SIGNING_PROPERTIES" ] || { echo "No upload key: $SPLITTEL_SIGNING_PROPERTIES" >&2; exit 1; }

(cd android && ./gradlew --quiet :app:lintRelease :app:bundleRelease :app:assembleRelease)

version=$(sed -n "s/.*versionName = '\(.*\)'.*/\1/p" android/app/build.gradle)
bundle="$out/splittel-$version.aab"
cp android/app/build/outputs/bundle/release/app-release.aab "$bundle"
"$JAVA_HOME/bin/jarsigner" -verify "$bundle" | grep -q '^jar verified' || { echo "The bundle is not signed" >&2; exit 1; }
echo "Ready: $bundle"
