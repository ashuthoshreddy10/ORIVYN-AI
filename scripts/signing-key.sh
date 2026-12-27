#!/usr/bin/env bash
# Makes a private key for signing the Android app, once. scripts/android.sh then uses it for every release build.
# Keep a copy of the folder in a safe place: without the key, a new version cannot be installed over the old one.
set -euo pipefail
umask 077
KEYS=${ORIVYN_KEYS:-$HOME/orivyn-keys}; FILE=$KEYS/orivyn.keystore
[ ! -e "$FILE" ] && [ ! -e "$KEYS/signing.env" ] || { echo "There is a key in $KEYS already. Nothing was changed." >&2; exit 1; }
JAVA=${ORIVYN_JAVA_HOME:-${JAVA_HOME:-"C:/Program Files/Android/Android Studio/jbr"}}
mkdir -p "$KEYS"; NATIVE=$KEYS
if command -v cygpath > /dev/null; then # Windows: only this user, no inherited rights
  NATIVE=$(cygpath -m "$KEYS"); MSYS_NO_PATHCONV=1 icacls "$NATIVE" /inheritance:r /grant:r "$(whoami.exe | tr -d '\r'):(OI)(CI)F" > /dev/null
fi
ORIVYN_NEW_PASSWORD=$(openssl rand -hex 24); export ORIVYN_NEW_PASSWORD
"$JAVA/bin/keytool" -genkeypair -keystore "$NATIVE/orivyn.keystore" -storetype PKCS12 -storepass:env ORIVYN_NEW_PASSWORD -alias orivyn -keyalg RSA -keysize 4096 -validity 18250 -dname "CN=ORIVYN"
printf "ORIVYN_KEYSTORE='%s'\nORIVYN_KEYSTORE_PASSWORD=%s\nORIVYN_KEY_ALIAS=orivyn\nORIVYN_KEY_PASSWORD=%s\n" "$NATIVE/orivyn.keystore" "$ORIVYN_NEW_PASSWORD" "$ORIVYN_NEW_PASSWORD" > "$KEYS/signing.env"
echo "Done: $KEYS. Copy this folder to a safe place that is not public."
"$JAVA/bin/keytool" -list -v -keystore "$NATIVE/orivyn.keystore" -storepass:env ORIVYN_NEW_PASSWORD | grep SHA256: | tr -d ' \t'
