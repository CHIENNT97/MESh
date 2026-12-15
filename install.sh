#!/bin/sh
# One-line SSH installer for luci-app-wifimesh on OpenWrt / ImmortalWrt
# Usage:
#   REPO="youruser/luci-app-wifimesh" sh install.sh
#   sh install.sh --uninstall

set -e

REPO="${REPO:-YOUR_USERNAME/luci-app-wifimesh}"
BRANCH="${BRANCH:-main}"
VERSION="2.1.1-1"
IPK_NAME="luci-app-wifimesh_${VERSION}_all.ipk"
DEPS="luci-base rpcd-mod-ucode ucode ucode-mod-fs ucode-mod-log ucode-mod-socket ucode-mod-ubus ucode-mod-uci ucode-mod-uloop"

log() {
	echo "[wifimesh] $*"
}

fail() {
	echo "[wifimesh] ERROR: $*" >&2
	exit 1
}

download_file() {
	url="$1"
	dest="$2"
	if command -v curl >/dev/null 2>&1; then
		curl -fsSL "$url" -o "$dest"
	elif command -v wget >/dev/null 2>&1; then
		wget -qO "$dest" "$url"
	elif command -v uclient-fetch >/dev/null 2>&1; then
		uclient-fetch -qO "$dest" "$url"
	else
		fail "Neither curl, wget, nor uclient-fetch is available."
	fi
}

if [ "${1:-}" = "--uninstall" ]; then
	log "Removing luci-app-wifimesh..."
	/etc/init.d/wifimesh stop >/dev/null 2>&1 || true
	/etc/init.d/wifimesh disable >/dev/null 2>&1 || true
	if command -v opkg >/dev/null 2>&1; then
		opkg remove luci-app-wifimesh || true
	fi
	/etc/init.d/rpcd restart >/dev/null 2>&1 || true
	rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache/ 2>/dev/null || true
	log "Uninstalled successfully."
	exit 0
fi

command -v opkg >/dev/null 2>&1 || fail "opkg not found. For apk-based OpenWrt snapshots, build from source using the included Makefile."

TMP_IPK="/tmp/${IPK_NAME}"
CLEAN_TMP=0

if [ -f "./${IPK_NAME}" ]; then
	log "Using local package ./${IPK_NAME}"
	cp "./${IPK_NAME}" "$TMP_IPK"
	CLEAN_TMP=1
else
	case "$REPO" in
		YOUR_USERNAME/*)
			fail "Set REPO=<github-user>/<repo-name>, e.g.: REPO=myname/luci-app-wifimesh sh install.sh"
			;;
	esac
	URL="https://raw.githubusercontent.com/${REPO}/${BRANCH}/${IPK_NAME}"
	log "Downloading ${URL}..."
	download_file "$URL" "$TMP_IPK" || fail "Failed to download ${URL}"
	CLEAN_TMP=1
fi

MISSING=""
for pkg in $DEPS; do
	if ! opkg list-installed | grep -q "^${pkg} - "; then
		MISSING="${MISSING} ${pkg}"
	fi
done

if [ -n "$MISSING" ]; then
	log "Installing missing dependencies:${MISSING}"
	opkg update || true
	# shellcheck disable=SC2086
	opkg install $MISSING
fi

log "Installing ${IPK_NAME}..."
opkg install --force-reinstall "$TMP_IPK"

[ "$CLEAN_TMP" = "1" ] && rm -f "$TMP_IPK"
rm -f /etc/config/wifimesh-opkg
rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache/ 2>/dev/null || true
/etc/init.d/rpcd restart >/dev/null 2>&1 || true
/etc/init.d/wifimesh restart >/dev/null 2>&1 || true

LAN_IP="$(uci -q get network.lan.ipaddr 2>/dev/null || echo '192.168.6.1')"
log "Done! Open http://${LAN_IP} -> Network -> WiFi Mesh"
