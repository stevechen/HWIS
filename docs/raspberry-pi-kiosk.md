# Raspberry Pi HDTV kiosk setup guide

This guide walks through deploying a hardened Raspberry Pi OS (64-bit) kiosk behind an HDTV to run `/display/slideshow` with zero Google or Admin logins on the device and zero playback bandwidth against Convex.

## Security architecture

Because the Raspberry Pi sits behind a TV in a shared school space with exposed USB ports and a removable SD card, security relies on strict least privilege across four layers:

1. **No Google or Admin login on the Pi.** The browser opens `/display/slideshow`, shows a 10-minute 6-digit pairing code, and receives a revocable read-only display token when an Admin approves it in `/admin/slideshow`. That token grants read access only to the slideshow playlist and precomputed leaderboard snapshots.
2. **Isolated read-only Google Drive account.** A school Admin creates a folder in their own `@hwhs.tc.edu.tw` Google Drive and shares that single folder as **Viewer** with a dedicated `hwis-tv-media` service account. The account is separate from `hwis-backup` and cannot read backups, write to Drive, or use personal Drive quota.
3. **Loopback-only media caching.** The local media daemon runs under a dedicated `hwis-media` user, binds strictly to `127.0.0.1:8787`, downloads each referenced Drive file once atomically, renders any referenced Web URL slides via headless Chromium to cached `1920×1080` PNGs (bypassing `X-Frame-Options` / CSP blocks and uploading compact thumbnails back to HWIS Admin), and prunes removed files so the SD card does not fill up.
4. **OS and physical port lockdown.** SSH accepts keys only, VNC is disabled, and `usbguard` blocks keyboards, mice, and USB drives plugged into the exposed USB ports behind the TV.

---

## Step 1: Create the isolated `hwis-tv-media` service account

Keep this service account completely separate from the `hwis-backup` account documented in [drive-backup-targets.md](drive-backup-targets.md).

1. Open Google Cloud Console for project `hwis-31a3d`.
2. Go to **IAM & Admin -> Service Accounts -> Create service account**.
3. Name it `hwis-tv-media` (email will look like `hwis-tv-media@hwis-31a3d.iam.gserviceaccount.com`).
4. Skip all project role assignments. Drive access comes strictly from folder sharing.
5. Open the **Keys** tab -> **Add key -> Create new key -> JSON** and save the file safely outside this repository.

## Step 2: Share the school Google Drive folder and verify Workspace policy

1. Have a school Admin sign into their `@hwhs.tc.edu.tw` Google Drive and create a folder (for example, `HWIS Lobby TV Media`). Because the school Admin owns the files uploaded there, 100% of media storage uses school Drive quota and zero bytes count against any personal account.
2. Click **Share** on that folder, add `hwis-tv-media@hwis-31a3d.iam.gserviceaccount.com` as **Viewer**, and save.
   - **Check Workspace external sharing:** If `@hwhs.tc.edu.tw` blocks sharing with external addresses (`*.iam.gserviceaccount.com`), Google Workspace IT will need to permit external Viewer sharing on that folder, or you can switch the media ingestion path to a School-LAN-only uploader later.
3. Copy the folder URL (for example, `https://drive.google.com/drive/folders/<FOLDER_ID>`).

## Step 3: Configure Convex production environment variables

Set the two media-only environment variables on your Convex production deployment (do not overwrite `GOOGLE_SERVICE_ACCOUNT_*` backup variables):

```bash
bunx convex env set GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL \
  'hwis-tv-media@hwis-31a3d.iam.gserviceaccount.com' --prod

bunx convex env set GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY \
  "$(jq -r .private_key ~/Downloads/hwis-tv-media.json)" --prod
```

Verify in HWIS `/admin/slideshow`:

1. Paste the shared Drive folder URL into **Google Drive Folder URL or ID** and click **Save Folder**.
2. Click **Sync Drive Folder** and confirm your test photo/video appears in the **Google Drive Media Library**.
3. Explicitly click **Add to Playlist** on any items you want live on the TV.

## Step 4: Prepare Raspberry Pi OS (64-bit)

1. Flash **Raspberry Pi OS with Desktop (64-bit)** (Bookworm or newer) using Raspberry Pi Imager.
2. In Imager OS customization:
   - Enable SSH with **public-key authentication only** and paste your SSH public key.
   - Configure school Wi-Fi or Ethernet and set timezone to `Asia/Taipei`.
   - Enable desktop auto-login for your kiosk user (for example, `pi`).
3. Boot the Pi connected to the HDTV over HDMI and verify SSH key login works from your laptop:
   ```bash
   ssh pi@hwis-tv.local
   ```
4. Ensure Node.js 22.6+ (or Bun) is installed on the Pi and HDMI audio output is selected (`raspi-config` -> **System Options -> Audio -> HDMI**).

## Step 5: Run the hardened kiosk setup script

Copy `scripts/pi-media-daemon/` and the read-only `hwis-tv-media.json` key onto the Pi over SCP:

```bash
scp -r scripts/pi-media-daemon pi@hwis-tv.local:/tmp/pi-media-daemon
scp ~/Downloads/hwis-tv-media.json pi@hwis-tv.local:/tmp/hwis-tv-media.json
```

SSH into the Pi and run the idempotent setup script (replace `<your-deployment>` with your production Convex site host):

```bash
sudo HWIS_ORIGIN="https://hwis.vercel.app" \
     HWIS_MANIFEST_URL="https://<your-deployment>.convex.site/api/display/manifest" \
     TV_MEDIA_KEY_SRC="/tmp/hwis-tv-media.json" \
     KIOSK_USER="pi" \
     ENABLE_USBGUARD="1" \
     ENABLE_CEC_SCHEDULE="1" \
     bash /tmp/pi-media-daemon/setup-pi-kiosk.sh

rm -rf /tmp/hwis-tv-media.json /tmp/pi-media-daemon
```

Optional environment overrides:

- `ENABLE_USBGUARD=0` (default) skips USB lockdown until you have verified SSH key login; set `ENABLE_USBGUARD=1` once SSH key login is confirmed.
- `ENABLE_CEC_SCHEDULE=1` is deprecated: static `/etc/cron.d/hwis-tv-power` schedules have been replaced by Admin-managed HDMI-CEC schedules in `/admin/slideshow`. The setup script always removes `/etc/cron.d/hwis-tv-power` if it exists, and prints a deprecation notice when `ENABLE_CEC_SCHEDULE=1` is still set.
- `HWIS_POLL_INTERVAL_MS=120000` controls how often the daemon checks the manifest (default 2 minutes).
- `HWIS_CEC_DEVICE` overrides HDMI-CEC adapter auto-detection (default: first existing `/dev/cec0` or `/dev/cec1`).

## Step 6: Pair the TV

1. Chromium launches `/display/slideshow` in fullscreen kiosk mode and displays a 6-digit pairing code (valid for 10 minutes).
2. From your own computer or phone, open `/admin/slideshow`, enter the 6-digit code and a display name (such as `Main Lobby TV`), and click **Approve Display**.
3. The TV automatically claims its read-only display token, hands it to `http://127.0.0.1:8787/token` so the local media daemon starts syncing referenced Drive files to `/var/lib/hwis-media` (persisted in `0600` `.display-token`), and starts playing the shared playlist.

## HDMI-CEC remote power and Asia/Taipei schedules

The `hwis-media-daemon` service controls HDTV power directly over HDMI-CEC and evaluates schedules locally, so TVs still turn on and off on time even if the network or Convex is unreachable.

- **Packages and permissions:** the setup script installs `cec-utils` and `v4l-utils`, adds `SupplementaryGroups=video` to `hwis-media-daemon.service`, and copies `power.ts` and `power-schedule.ts` alongside the other daemon files so the service user can access `/dev/cec0` (or `/dev/cec1`).
- **Admin-managed schedules:** open `/admin/slideshow` to configure the global weekly power schedule, per-display overrides, display-specific holiday/event overrides, and Manual Only mode. Schedules use Asia/Taipei wall-clock time and are evaluated offline by the daemon with the same logic as the backend.
- **Remote commands:** Admin buttons in `/admin/slideshow` send `on`, `off`, and `refresh` commands through the loopback endpoint `POST /power/command`. Commands expire after 15 minutes and are deduplicated and acknowledged over `POST /api/display/power-status`.
- **Physical IR remote:** the daemon polls `queryPowerStatus()` every 60 seconds and reports real TV state changes to HWIS without issuing corrective `on`/`off` commands, so a teacher using the physical remote remains in control.
- **Clock guard:** schedule transitions, boot reconciliation, and command expiry are skipped while the Pi clock is before 2025 so an unpaired RTC cannot misfire power commands before NTP syncs.
- **Upgrading from cron:** earlier installs used `/etc/cron.d/hwis-tv-power`. Re-running `setup-pi-kiosk.sh` always deletes that legacy cron file; existing static times should be recreated as an Admin-managed schedule in `/admin/slideshow`.

## USB maintenance over SSH

While `usbguard` is enabled, any keyboard, mouse, or USB flash drive plugged behind the TV is blocked automatically. If you ever need to plug in a USB keyboard temporarily while onsite:

```bash
# List blocked USB devices with their IDs
sudo usbguard list-devices

# Temporarily allow device <ID> until the next reboot (does not change rules.conf)
sudo usbguard allow-device <ID>
```

## Incident response: tampered or stolen Raspberry Pi

If a Raspberry Pi is ever stolen or tampered with:

1. Open `/admin/slideshow` and click **Revoke** on that display. Its read-only display token stops working immediately for both the slideshow and leaderboard snapshots.
2. Open Google Cloud Console -> **IAM & Admin -> Service Accounts -> `hwis-tv-media` -> Keys** and delete the compromised JSON key (then generate a new key for remaining displays).
3. Neither HWIS Admin accounts, student rosters, evaluations, nor Drive archive backups are exposed by the Pi.

## Updating an existing Raspberry Pi kiosk

Whenever `scripts/pi-media-daemon/` changes (such as adding Web URL Chromium screenshot capture), copy the updated folder to the Pi and re-run the idempotent setup script:

```bash
scp -r scripts/pi-media-daemon pi@hwis-tv.local:/tmp/pi-media-daemon
ssh pi@hwis-tv.local 'sudo HWIS_ORIGIN="https://hwis.vercel.app" HWIS_MANIFEST_URL="https://<your-deployment>.convex.site/api/display/manifest" bash /tmp/pi-media-daemon/setup-pi-kiosk.sh && rm -rf /tmp/pi-media-daemon'
```

_(Because `/etc/hwis-media/tv-media-key.json` and `/var/lib/hwis-media/.display-token` already exist on the Pi, you do not need `TV_MEDIA_KEY_SRC` or re-pairing. Re-running the script also installs `power.ts` + `power-schedule.ts`, adds `SupplementaryGroups=video` to the daemon unit, and automatically removes any legacy `/etc/cron.d/hwis-tv-power` cron file.)_

## Manual hardware verification checklist

Run through these checks before mounting the Pi behind the lobby HDTV:

- [ ] **Local media daemon health:** `curl -s http://127.0.0.1:8787/health` returns `{"ok":true,"paired":true,...,"cecAvailable":true,"cecAdapter":"cec-ctl","reportedPower":"on","daemonVersion":2}` (CEC fields show `cecAvailable:false` and a `cecError` if no adapter/TV is connected) and `ss -tlnp | grep 8787` shows it bound only to `127.0.0.1`.
- [ ] **File permissions:** `stat -c '%a %U:%G' /etc/hwis-media/tv-media-key.json /var/lib/hwis-media/.display-token` both show `600 hwis-media:hwis-media`.
- [ ] **Auto-boot recovery:** Unplug and reconnect the Pi's power; verify Chromium boots straight back to `/display/slideshow` with no login prompt, no "Restore pages?" dialog, and starts playing cached media.
- [ ] **Unmuted HDMI video playback:** Add an MP4 video to the Playlist, wait for the daemon to cache it, and confirm it plays full-screen with audio through the HDTV speakers and advances to the next slide when finished.
- [ ] **USB port lockdown:** Plug a USB keyboard and a USB flash drive into the Pi's USB ports; confirm `sudo usbguard list-devices` marks them `block` and keystrokes do nothing on the TV.
- [ ] **SSH key-only enforcement:** From another machine without your SSH key, confirm `ssh -o PubkeyAuthentication=no pi@hwis-tv.local` fails with `Permission denied (publickey)` and VNC ports are closed.
- [ ] **Instant revocation:** Click **Revoke** for the test screen in `/admin/slideshow` and confirm the TV drops playback immediately and returns to the 6-digit pairing screen.
- [ ] **HDMI-CEC power control:** Confirm `/health` reports `cecAvailable:true` and `cecAdapter` (`cec-ctl` preferred, `cec-client` fallback), use the Admin `on`/`off`/`refresh` controls in `/admin/slideshow` to verify the HDTV powers on/off and reports `reportedPower`, and confirm `ls /etc/cron.d/hwis-tv-power` returns "No such file or directory".
