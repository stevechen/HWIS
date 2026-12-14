#!/usr/bin/env bash
# scripts/convex-dev-wrapper.sh
# A supervised wrapper for 'convex dev' that auto-restarts the local backend
# if it stops responding after sleep/wake cycles.

set -euo pipefail

LOG_FILE="$HOME/.convex/dev-watch.log"
mkdir -p "$(dirname "$LOG_FILE")"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

cleanup() {
    log "Shutting down wrapper..."
    # Kill the convex dev process group if possible, or just the child
    if [ -n "${CONVEX_DEV_PID:-}" ]; then
        kill -TERM "$CONVEX_DEV_PID" 2>/dev/null || true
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

start_convex_dev() {
    log "Starting convex dev..."
    # Start in a new process group so we can manage it and its children
    bunx convex dev --tail-logs --typecheck=disable &
    CONVEX_DEV_PID=$!
}

start_convex_dev

FAILURES=0
while true; do
    sleep 5
    if is_backend_healthy; then
        FAILURES=0
    else
        FAILURES=$((FAILURES + 1))
        log "Backend unhealthy (attempt $FAILURES/3)..."
        
        if [ "$FAILURES" -ge 3 ]; then
            log "Backend unresponsive. Killing stale processes and restarting..."
            
            # Kill the dev command
            if [ -n "${CONVEX_DEV_PID:-}" ]; then
                kill -9 "$CONVEX_DEV_PID" 2>/dev/null || true
            fi
            
            # Kill the actual backend child process that the CLI left behind
            pkill -f "convex-local-backend" || true
            
            # Reset and restart
            FAILURES=0
            start_convex_dev
        fi
    fi
done
