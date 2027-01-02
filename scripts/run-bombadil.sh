#!/bin/bash
#
# Run Bombadil property-based UI tests against locally managed Convex + Vite servers.
# Mirrors scripts/run-e2e.sh so local Convex/Vite lifecycle and auth env match E2E runs.

set -e

VITE_PORT="${VITE_PORT:-5173}"
VITE_PID=""
CONVEX_PID=""
CONVEX_STARTED="0"

convex_ready() {
	curl -s --max-time 2 http://localhost:3210 >/dev/null 2>&1 &&
		curl -s --max-time 2 http://localhost:3211 >/dev/null 2>&1
}

stop_owned_convex() {
	if [ -n "$CONVEX_PID" ]; then
		kill "$CONVEX_PID" 2>/dev/null || true
		wait "$CONVEX_PID" 2>/dev/null || true
	fi

	local backend_pids
	backend_pids="$(lsof -ti tcp:3210 -sTCP:LISTEN 2>/dev/null || true)"
	if [ -n "$backend_pids" ]; then
		kill $backend_pids 2>/dev/null || true
	fi
	CONVEX_PID=""
}

cleanup() {
	echo -e "\033[1;33mShutting down Bombadil servers...\033[0m" >&2
	if [ -n "$VITE_PID" ]; then
		kill "$VITE_PID" 2>/dev/null || true
		wait "$VITE_PID" 2>/dev/null || true
	fi
	if [ "$CONVEX_STARTED" = "1" ]; then
		stop_owned_convex
	fi
	echo -e "\033[1;32mBombadil servers stopped\033[0m" >&2
}
trap cleanup EXIT INT TERM

if lsof -ti "tcp:${VITE_PORT}" >/dev/null 2>&1; then
	echo -e "\033[1;33mPort ${VITE_PORT} in use; freeing it...\033[0m" >&2
	lsof -ti "tcp:${VITE_PORT}" | xargs kill 2>/dev/null || true
	sleep 1
fi

export CONVEX_URL="${CONVEX_URL:-http://127.0.0.1:3210}"
export PUBLIC_CONVEX_URL="${PUBLIC_CONVEX_URL:-$CONVEX_URL}"
export SITE_URL="${SITE_URL:-http://localhost:${VITE_PORT}}"
export VITE_SITE_URL="${VITE_SITE_URL:-$SITE_URL}"
export PUBLIC_SITE_URL="${PUBLIC_SITE_URL:-$SITE_URL}"
export BETTER_AUTH_SECRET="${BETTER_AUTH_SECRET:-e2e-local-better-auth-secret-change-me}"
unset CONVEX_DEPLOYMENT
unset CONVEX_AUTH_TOKEN

if convex_ready; then
	echo -e "\033[1;32mConvex dev server already running, reusing it...\033[0m" >&2
else
	echo -e "\033[1;32mStarting Convex dev server...\033[0m" >&2
	CI=1 bunx convex dev --tail-logs --typecheck=disable >&2 &
	CONVEX_PID=$!
	CONVEX_STARTED="1"
fi

echo -e "\033[1;33mWaiting for Convex to be ready...\033[0m" >&2
MAX_RETRIES=60
RETRY_COUNT=0
while [ $RETRY_COUNT -lt $MAX_RETRIES ]; do
	if convex_ready; then
		echo -e "\033[1;32mConvex is ready!\033[0m" >&2
		break
	fi
	RETRY_COUNT=$((RETRY_COUNT + 1))
	if [ $RETRY_COUNT -eq $MAX_RETRIES ]; then
		echo -e "\033[1;31mFailed to start Convex after $MAX_RETRIES attempts\033[0m" >&2
		exit 1
	fi
	sleep 1
done

echo -e "\033[1;32mStarting Vite dev server on port ${VITE_PORT}...\033[0m" >&2
bun run dev -- --port "${VITE_PORT}" --strictPort >&2 &
VITE_PID=$!

echo -e "\033[1;33mWaiting for Vite to be ready...\033[0m" >&2
MAX_RETRIES=120
RETRY_COUNT=0
while [ $RETRY_COUNT -lt $MAX_RETRIES ]; do
	if curl -s "http://localhost:${VITE_PORT}" >/dev/null 2>&1; then
		echo -e "\033[1;32mVite is ready!\033[0m" >&2
		break
	fi
	RETRY_COUNT=$((RETRY_COUNT + 1))
	if [ $RETRY_COUNT -eq $MAX_RETRIES ]; then
		echo -e "\033[1;31mFailed to start Vite after $MAX_RETRIES attempts\033[0m" >&2
		exit 1
	fi
	sleep 1
done

echo -e "\033[1;32mRunning Bombadil suites...\033[0m" >&2
bun run scripts/run-bombadil.ts "$@"
