#!/usr/bin/env bash
# scripts/convex-dev-wrapper.sh
# A supervised wrapper for 'convex dev' that auto-restarts the local backend
# if it stops responding after sleep/wake cycles.

set -euo pipefail

LOG_FILE="$HOME/.convex/dev-watch.log"
mkdir -p "$(dirname "$LOG_FILE")"

STARTUP_TIMEOUT_SECONDS="${CONVEX_STARTUP_TIMEOUT_SECONDS:-180}"
POLL_INTERVAL=5
MAX_RUNTIME_FAILURES=3
CLEANED_UP=0
STARTED=0
START_TIME=0
FAILURES=0

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

cleanup() {
    if [ "$CLEANED_UP" -eq 1 ]; then
        return
    fi
    CLEANED_UP=1
    log "Shutting down wrapper..."
    if [ -n "${CONVEX_DEV_PID:-}" ]; then
        kill -TERM "$CONVEX_DEV_PID" 2>/dev/null || true
        wait "$CONVEX_DEV_PID" 2>/dev/null || true
    fi
    exit 0
}

trap cleanup EXIT INT TERM

# The probe function
is_backend_healthy() {
    # Probing /instance_name is more reliable than a simple TCP check
    # because the TCP port might be held by a hung/zombie process.
    response=$(curl -s -m 2 http://127.0.0.1:3210/instance_name || echo "")
    if [[ -n "$response" ]]; then
        return 0 # Healthy
    else
        return 1 # Unhealthy
    fi
}

restart_convex_dev() {
    if [ -n "${CONVEX_DEV_PID:-}" ]; then
        kill -9 "$CONVEX_DEV_PID" 2>/dev/null || true
    fi
    pkill -f "convex-local-backend" 2>/dev/null || true
    start_convex_dev
}

start_convex_dev() {
    STARTED=0
    FAILURES=0
    START_TIME=$(date +%s)
    log "Starting convex dev..."
    # Start in a new process group so we can manage it and its children
    bunx convex dev --tail-logs --typecheck=disable &
    CONVEX_DEV_PID=$!
}

start_convex_dev

while true; do
    sleep "$POLL_INTERVAL"
    if ! kill -0 "$CONVEX_DEV_PID" 2>/dev/null; then
        log "convex dev exited unexpectedly. Restarting..."
        pkill -f "convex-local-backend" 2>/dev/null || true
        start_convex_dev
        continue
    fi

    if is_backend_healthy; then
        if [ "$STARTED" -eq 0 ]; then
            log "Backend is healthy."
            STARTED=1
        fi
        FAILURES=0
    elif [ "$STARTED" -eq 0 ]; then
        ELAPSED=$(( $(date +%s) - START_TIME ))
        if [ "$ELAPSED" -ge "$STARTUP_TIMEOUT_SECONDS" ]; then
            log "Backend failed to become healthy within ${STARTUP_TIMEOUT_SECONDS}s. Killing stale processes and restarting..."
            restart_convex_dev
        fi
    else
        FAILURES=$((FAILURES + 1))
        log "Backend unhealthy (attempt $FAILURES/$MAX_RUNTIME_FAILURES)..."

        if [ "$FAILURES" -ge "$MAX_RUNTIME_FAILURES" ]; then
            log "Backend unresponsive. Killing stale processes and restarting..."
            restart_convex_dev
        fi
    fi
done
