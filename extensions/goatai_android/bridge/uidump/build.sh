#!/usr/bin/env bash
# Recompila goatai-uidump.jar (dex) a partir de GoataiUiDump.java.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SDK="${ANDROID_HOME:-$HOME/Android/Sdk}"
ANDROID_JAR="$(ls -d "$SDK"/platforms/android-*/android.jar | sort -V | tail -1)"
D8="$(ls -d "$SDK"/build-tools/*/d8 | sort -V | tail -1)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
javac --release 11 -cp "$ANDROID_JAR" -d "$TMP/classes" "$HERE/GoataiUiDump.java"
"$D8" --min-api 26 --lib "$ANDROID_JAR" --output "$TMP" "$TMP/classes/GoataiUiDump.class"
(cd "$TMP" && zip -q -X "$HERE/../goatai-uidump.jar" classes.dex)
echo "gerado: $(readlink -f "$HERE/../goatai-uidump.jar")"
