#!/bin/sh
set -eu

REPO="NewGuy012/logos2rhema"
APP_NAME="Logos2Rhema.app"
ZIP_NAME="Logos2Rhema.zip"
CHECKSUMS_NAME="SHA256SUMS.txt"
BUNDLE_ID="dev.logos2rhema.macos"

TMP_DIR=""
STAGED_APP=""

fail() {
	printf 'Error: %s\n' "$1" >&2
	exit 1
}

cleanup() {
	if [ -n "$TMP_DIR" ]; then rm -rf "$TMP_DIR"; fi
	if [ -n "$STAGED_APP" ]; then rm -rf "$STAGED_APP"; fi
}
trap cleanup EXIT INT TERM

download() {
	case "$1" in
		https://*) curl -fsSL --proto '=https' --tlsv1.2 -o "$2" "$1" ;;
		http://127.0.0.1:*|http://localhost:*) curl -fsSL --proto '=http' -o "$2" "$1" ;;
		*) fail "Unsupported release URL: $1" ;;
	esac
}

if [ "$(uname -s)" != "Darwin" ]; then
	fail "Logos2Rhema macOS menu bar app can only be installed on macOS."
fi

macos_version="$(sw_vers -productVersion)"
macos_major="${macos_version%%.*}"
if ! printf '%s' "$macos_major" | grep -Eq '^[0-9]+$' || [ "$macos_major" -lt 14 ]; then
	fail "Logos2Rhema requires macOS 14 or newer (detected $macos_version)."
fi

VERSION="${1:-latest}"
if ! printf '%s' "$VERSION" | grep -Eq '^[A-Za-z0-9._-]+$'; then
	fail "Invalid version '$VERSION'."
fi

if [ -n "${LOGOS2RHEMA_RELEASE_BASE_URL:-}" ]; then
	BASE_URL="${LOGOS2RHEMA_RELEASE_BASE_URL%/}"
elif [ "$VERSION" = "latest" ]; then
	BASE_URL="https://github.com/${REPO}/releases/latest/download"
else
	BASE_URL="https://github.com/${REPO}/releases/download/${VERSION}"
fi

if [ -n "${LOGOS2RHEMA_INSTALL_DIR:-}" ]; then
	INSTALL_DIR="$LOGOS2RHEMA_INSTALL_DIR"
	mkdir -p "$INSTALL_DIR"
elif [ -d "/Applications" ] && [ -w "/Applications" ]; then
	INSTALL_DIR="/Applications"
else
	INSTALL_DIR="$HOME/Applications"
	mkdir -p "$INSTALL_DIR"
fi

TARGET_APP="${INSTALL_DIR}/${APP_NAME}"
if [ -e "$TARGET_APP" ] && [ ! -w "$TARGET_APP" ]; then
	fail "Cannot replace existing $TARGET_APP (insufficient permissions)."
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/logos2rhema-install.XXXXXX")"
ZIP_PATH="${TMP_DIR}/${ZIP_NAME}"
CHECKSUMS_PATH="${TMP_DIR}/${CHECKSUMS_NAME}"

printf 'Downloading Logos2Rhema (%s)...\n' "$VERSION"
download "${BASE_URL}/${ZIP_NAME}" "$ZIP_PATH" || fail "Failed to download ${ZIP_NAME} from ${BASE_URL}."
download "${BASE_URL}/${CHECKSUMS_NAME}" "$CHECKSUMS_PATH" || fail "Failed to download ${CHECKSUMS_NAME} from ${BASE_URL}."

expected_sha="$(awk -v file="$ZIP_NAME" '$2 == file { print $1; exit }' "$CHECKSUMS_PATH" | tr 'A-F' 'a-f')"
if ! printf '%s' "$expected_sha" | grep -Eq '^[0-9a-f]{64}$'; then
	fail "Could not find a valid SHA-256 checksum for ${ZIP_NAME} in ${CHECKSUMS_NAME}."
fi

actual_sha="$(shasum -a 256 "$ZIP_PATH" | awk '{ print $1 }' | tr 'A-F' 'a-f')"
if [ "$actual_sha" != "$expected_sha" ]; then
	fail "SHA-256 checksum mismatch for ${ZIP_NAME} (expected ${expected_sha}, got ${actual_sha})."
fi

EXTRACT_DIR="${TMP_DIR}/extracted"
mkdir -p "$EXTRACT_DIR"
ditto -x -k "$ZIP_PATH" "$EXTRACT_DIR"

EXTRACTED_APP="${EXTRACT_DIR}/${APP_NAME}"
if [ ! -d "$EXTRACTED_APP" ]; then
	fail "Archive did not contain ${APP_NAME}."
fi

codesign --verify --deep --strict "$EXTRACTED_APP" || fail "Downloaded app failed code signature verification."

if [ "${LOGOS2RHEMA_NO_OPEN:-0}" != "1" ] && pgrep -x "Logos2Rhema" >/dev/null 2>&1; then
	osascript -e "tell application id \"${BUNDLE_ID}\" to quit" >/dev/null 2>&1 || true
	sleep 1
	pkill -x "Logos2Rhema" >/dev/null 2>&1 || true
fi

STAGED_APP="${INSTALL_DIR}/.${APP_NAME}.new.$$"
BACKUP_APP="${INSTALL_DIR}/.${APP_NAME}.bak.$$"
ditto "$EXTRACTED_APP" "$STAGED_APP"

if [ -e "$TARGET_APP" ]; then
	mv "$TARGET_APP" "$BACKUP_APP"
fi

if mv "$STAGED_APP" "$TARGET_APP"; then
	STAGED_APP=""
	rm -rf "$BACKUP_APP"
else
	if [ -e "$BACKUP_APP" ]; then
		mv "$BACKUP_APP" "$TARGET_APP" || true
	fi
	fail "Failed to install to $TARGET_APP."
fi

installed_version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "${TARGET_APP}/Contents/Info.plist" 2>/dev/null || printf '%s' "$VERSION")"
printf 'Installed Logos2Rhema %s to %s\n' "$installed_version" "$TARGET_APP"

if [ "${LOGOS2RHEMA_NO_OPEN:-0}" != "1" ]; then
	open "$TARGET_APP"
	printf 'Logos2Rhema is now running in your menu bar (press Option+Command+B anytime to toggle).\n'
fi
