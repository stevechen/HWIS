#!/usr/bin/env bash
#
# HWIS Raspberry Pi OS (64-bit) Hardened HDTV Kiosk Setup Script
#
# Idempotent provisioning script for a Raspberry Pi connected behind a lobby HDTV.
# Configures:
#   1. Dedicated low-privilege `hwis-media` user and systemd daemon on 127.0.0.1:8787
#   2. Chromium kiosk auto-boot to /display/slideshow with unmuted video autoplay
#   3. SSH key-only remote maintenance (disabling password SSH and VNC)
#   4. Physical USB lockdown via usbguard (blocks keyboards, mice, and USB drives)
#   5. HDMI-CEC power control prepared for Admin-managed schedules in /admin/slideshow
#
# Usage:
#   sudo HWIS_ORIGIN="https://hwis.vercel.app" \
#        HWIS_MANIFEST_URL="https://<your-deployment>.convex.site/api/display/manifest" \
#        TV_MEDIA_KEY_SRC="/tmp/hwis-tv-media.json" \
#        KIOSK_USER="pi" \
#        ENABLE_USBGUARD="1" \
#        ENABLE_CEC_SCHEDULE="1" \
#        bash scripts/pi-media-daemon/setup-pi-kiosk.sh

set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
	echo "Run this script as root (sudo bash $0)." >&2
	exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

HWIS_ORIGIN="${HWIS_ORIGIN:-https://hwis.vercel.app}"
HWIS_MANIFEST_URL="${HWIS_MANIFEST_URL:-}"
TV_MEDIA_KEY_SRC="${TV_MEDIA_KEY_SRC:-}"
KIOSK_USER="${KIOSK_USER:-${SUDO_USER:-pi}}"
MEDIA_USER="hwis-media"
INSTALL_DIR="/opt/hwis-media-daemon"
CONFIG_DIR="/etc/hwis-media"
CACHE_DIR="/var/lib/hwis-media"
MEDIA_PORT="${HWIS_MEDIA_PORT:-8787}"
POLL_INTERVAL_MS="${HWIS_POLL_INTERVAL_MS:-120000}"
ENABLE_USBGUARD="${ENABLE_USBGUARD:-0}"
ENABLE_CEC_SCHEDULE="${ENABLE_CEC_SCHEDULE:-0}"

if [[ -z "${HWIS_MANIFEST_URL}" ]]; then
	echo "HWIS_MANIFEST_URL is required (e.g. https://<deployment>.convex.site/api/display/manifest)." >&2
	exit 1
fi

if ! id -u "${KIOSK_USER}" >/dev/null 2>&1; then
	echo "KIOSK_USER '${KIOSK_USER}' does not exist on this system." >&2
	exit 1
fi

KIOSK_HOME="$(getent passwd "${KIOSK_USER}" | cut -d: -f6)"

echo "==> Installing system packages..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq \
	ca-certificates \
	cec-utils \
	curl \
	unclutter \
	usbguard \
	v4l-utils

if ! command -v chromium >/dev/null 2>&1 && ! command -v chromium-browser >/dev/null 2>&1; then
	apt-get install -y -qq chromium || apt-get install -y -qq chromium-browser
fi

CHROMIUM_BIN="$(command -v chromium || command -v chromium-browser)"

# Detect runtime for the TypeScript media daemon (Bun or Node 22.6+ strip-types)
DAEMON_EXEC=""
if command -v bun >/dev/null 2>&1; then
	DAEMON_EXEC="$(command -v bun) run ${INSTALL_DIR}/cli.ts"
elif command -v node >/dev/null 2>&1; then
	NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
	if [[ "${NODE_MAJOR}" -ge 23 ]]; then
		DAEMON_EXEC="$(command -v node) ${INSTALL_DIR}/cli.ts"
	elif [[ "${NODE_MAJOR}" -ge 22 ]]; then
		DAEMON_EXEC="$(command -v node) --experimental-strip-types ${INSTALL_DIR}/cli.ts"
	fi
fi

if [[ -z "${DAEMON_EXEC}" ]]; then
	echo "Install Bun or Node.js 22.6+ before running this script." >&2
	exit 1
fi

echo "==> Provisioning dedicated ${MEDIA_USER} user and directories..."
if ! id -u "${MEDIA_USER}" >/dev/null 2>&1; then
	useradd --system --no-create-home --shell /usr/sbin/nologin "${MEDIA_USER}"
fi
if getent group video >/dev/null 2>&1; then
	usermod -aG video "${MEDIA_USER}"
fi

install -d -m 0755 "${INSTALL_DIR}"
install -m 0644 "${SCRIPT_DIR}/server.ts" "${INSTALL_DIR}/server.ts"
install -m 0644 "${SCRIPT_DIR}/screenshot.ts" "${INSTALL_DIR}/screenshot.ts"
install -m 0644 "${SCRIPT_DIR}/power.ts" "${INSTALL_DIR}/power.ts"
install -m 0644 "${SCRIPT_DIR}/power-schedule.ts" "${INSTALL_DIR}/power-schedule.ts"
install -m 0755 "${SCRIPT_DIR}/cli.ts" "${INSTALL_DIR}/cli.ts"
cat > "${INSTALL_DIR}/package.json" <<'EOF'
{
  "name": "hwis-media-daemon",
  "private": true,
  "type": "module"
}
EOF
chmod 0644 "${INSTALL_DIR}/package.json"

install -d -m 0750 -o root -g "${MEDIA_USER}" "${CONFIG_DIR}"
install -d -m 0750 -o "${MEDIA_USER}" -g "${MEDIA_USER}" "${CACHE_DIR}"

KEY_DEST="${CONFIG_DIR}/tv-media-key.json"
if [[ -n "${TV_MEDIA_KEY_SRC}" ]]; then
	if [[ ! -f "${TV_MEDIA_KEY_SRC}" ]]; then
		echo "TV_MEDIA_KEY_SRC '${TV_MEDIA_KEY_SRC}' does not exist." >&2
		exit 1
	fi
	install -m 0600 -o "${MEDIA_USER}" -g "${MEDIA_USER}" "${TV_MEDIA_KEY_SRC}" "${KEY_DEST}"
elif [[ ! -f "${KEY_DEST}" ]]; then
	echo "Provide TV_MEDIA_KEY_SRC pointing to the read-only hwis-tv-media JSON key." >&2
	exit 1
fi

cat > "${CONFIG_DIR}/daemon.env" <<EOF
HWIS_MANIFEST_URL=${HWIS_MANIFEST_URL}
HWIS_ALLOWED_ORIGIN=${HWIS_ORIGIN}
HWIS_CACHE_DIR=${CACHE_DIR}
HWIS_DISPLAY_TOKEN_FILE=${CACHE_DIR}/.display-token
GOOGLE_TV_MEDIA_KEY_FILE=${KEY_DEST}
HWIS_MEDIA_PORT=${MEDIA_PORT}
HWIS_POLL_INTERVAL_MS=${POLL_INTERVAL_MS}
HWIS_CHROMIUM_BIN=${CHROMIUM_BIN}
EOF
chown root:"${MEDIA_USER}" "${CONFIG_DIR}/daemon.env"
chmod 0640 "${CONFIG_DIR}/daemon.env"

echo "==> Installing hwis-media-daemon.service..."
cat > /etc/systemd/system/hwis-media-daemon.service <<EOF
[Unit]
Description=HWIS Local Loopback Media Sync Daemon
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${MEDIA_USER}
Group=${MEDIA_USER}
SupplementaryGroups=video
Environment=HOME=/tmp
Environment=XDG_CONFIG_HOME=/tmp/chromium-config
Environment=XDG_CACHE_HOME=/tmp/chromium-cache
EnvironmentFile=${CONFIG_DIR}/daemon.env
ExecStart=${DAEMON_EXEC}
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=${CACHE_DIR}
ProtectKernelTunables=true
ProtectControlGroups=true
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK

[Install]
WantedBy=multi-user.target
EOF

echo "==> Configuring Chromium kiosk launcher (Wayland + X11) with unmuted autoplay and crash recovery..."
KIOSK_UID="$(id -u "${KIOSK_USER}")"
cat > /usr/local/bin/hwis-kiosk-launch.sh <<EOF
#!/usr/bin/env bash
set -euo pipefail

SLIDESHOW_URL="${HWIS_ORIGIN%/}/display/slideshow"
export XDG_RUNTIME_DIR="/run/user/${KIOSK_UID}"

EXTRA_FLAGS=()
if [[ -S "\${XDG_RUNTIME_DIR}/wayland-0" ]]; then
	export WAYLAND_DISPLAY="wayland-0"
	EXTRA_FLAGS+=(--ozone-platform=wayland --enable-features=UseOzonePlatform)
else
	export DISPLAY="\${DISPLAY:-:0}"
	export XAUTHORITY="${KIOSK_HOME}/.Xauthority"
	# Disable screen blanking when running under X11
	if command -v xset >/dev/null 2>&1; then
		xset s off || true
		xset -dpms || true
		xset s noblank || true
	fi
	# Hide mouse cursor after inactivity
	if command -v unclutter >/dev/null 2>&1; then
		unclutter -idle 0.5 -root >/dev/null 2>&1 &
	fi
fi

# Clear crash flags so Chromium never blocks behind a "Restore pages?" bubble
PREFS_FILE="${KIOSK_HOME}/.config/chromium/Default/Preferences"
if [[ -f "\${PREFS_FILE}" ]]; then
	sed -i 's/"exited_cleanly":false/"exited_cleanly":true/' "\${PREFS_FILE}" || true
	sed -i 's/"exit_type":"Crashed"/"exit_type":"Normal"/' "\${PREFS_FILE}" || true
fi

exec "${CHROMIUM_BIN}" \\
	"\${EXTRA_FLAGS[@]}" \\
	--kiosk \\
	--autoplay-policy=no-user-gesture-required \\
	--noerrdialogs \\
	--disable-infobars \\
	--disable-session-crashed-bubble \\
	--disable-features=Translate \\
	--no-first-run \\
	--check-for-update-interval=31536000 \\
	"\${SLIDESHOW_URL}"
EOF
chmod 0755 /usr/local/bin/hwis-kiosk-launch.sh

cat > /etc/systemd/system/hwis-kiosk.service <<EOF
[Unit]
Description=HWIS HDTV Chromium Kiosk
After=graphical.target hwis-media-daemon.service
Wants=hwis-media-daemon.service

[Service]
Type=simple
User=${KIOSK_USER}
Environment=XDG_RUNTIME_DIR=/run/user/${KIOSK_UID}
ExecStart=/usr/local/bin/hwis-kiosk-launch.sh
Restart=always
RestartSec=3

[Install]
WantedBy=graphical.target
EOF

echo "==> Hardening SSH (key-only) and disabling VNC..."
AUTH_KEYS="${KIOSK_HOME}/.ssh/authorized_keys"
if [[ -s "${AUTH_KEYS}" ]]; then
	install -d -m 0755 /etc/ssh/sshd_config.d
	cat > /etc/ssh/sshd_config.d/99-hwis-kiosk.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
ChallengeResponseAuthentication no
PermitRootLogin no
PubkeyAuthentication yes
EOF
	systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true
else
	echo "WARNING: ${AUTH_KEYS} is missing or empty. Skipping SSH password lockdown to avoid locking you out." >&2
	echo "Add your SSH public key first, then re-run this script." >&2
fi

for vnc_svc in wayvnc vncserver-x11-serviced; do
	if systemctl list-unit-files "${vnc_svc}.service" >/dev/null 2>&1; then
		systemctl disable --now "${vnc_svc}.service" 2>/dev/null || true
	fi
done

if [[ "${ENABLE_USBGUARD}" == "1" ]]; then
	echo "==> Configuring usbguard default-block policy for exposed USB ports..."
	if [[ ! -s "${AUTH_KEYS}" ]]; then
		echo "REFUSING to enable usbguard without SSH keys in ${AUTH_KEYS} (would block local keyboard recovery)." >&2
		exit 1
	fi
	# Allow only internal USB hubs so newly attached keyboards, mice, and USB drives behind the TV are blocked
	usbguard generate-policy | grep -E 'with-interface 09:00:' > /etc/usbguard/rules.conf || true
	sed -i 's/^ImplicitPolicyTarget=.*/ImplicitPolicyTarget=block/' /etc/usbguard/usbguard-daemon.conf
	chmod 0600 /etc/usbguard/rules.conf
	systemctl enable --now usbguard.service
else
	echo "==> Skipping usbguard activation (set ENABLE_USBGUARD=1 after verifying SSH key login)."
fi

echo "==> Removing legacy static HDMI-CEC cron (power schedules are Admin-managed in /admin/slideshow)..."
rm -f /etc/cron.d/hwis-tv-power
if [[ "${ENABLE_CEC_SCHEDULE}" == "1" ]]; then
	echo "NOTICE: ENABLE_CEC_SCHEDULE static CEC cron is deprecated and has been replaced by Admin-managed schedules in ${HWIS_ORIGIN%/}/admin/slideshow."
fi

echo "==> Enabling and restarting services..."
systemctl daemon-reload
systemctl enable hwis-media-daemon.service hwis-kiosk.service
systemctl restart hwis-media-daemon.service hwis-kiosk.service

echo ""
echo "Setup complete."
echo "1. Confirm the local media daemon is healthy: curl -s http://127.0.0.1:${MEDIA_PORT}/health"
echo "2. Read the 6-digit pairing code on the HDTV and approve it in ${HWIS_ORIGIN%/}/admin/slideshow."
echo "3. Delete the temporary source key file if you copied it to /tmp."
