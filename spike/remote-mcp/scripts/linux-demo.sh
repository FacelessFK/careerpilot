#!/usr/bin/env bash
# Starts a free temporary HTTPS tunnel (cloudflared quick tunnel) and the spike server behind it.
# Ctrl+C stops both and deletes the synthetic data. Everything here is synthetic.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v cloudflared >/dev/null || { echo "cloudflared is not installed (see the guide, step 3)"; exit 1; }
PORT="${PORT:-8787}"
LOG="$(mktemp)"
TUN="" ; SRV=""
cleanup() {
  echo; echo "Stopping tunnel and server..."
  [ -n "$SRV" ] && kill "$SRV" 2>/dev/null || true
  [ -n "$TUN" ] && kill "$TUN" 2>/dev/null || true
  rm -f "$LOG"; rm -rf data
  echo "Stopped. Synthetic data deleted."
}
trap cleanup EXIT INT TERM
cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:${PORT}" >"$LOG" 2>&1 &
TUN=$!
URL=""
for _ in $(seq 1 60); do
  URL="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" | head -1 || true)"
  [ -n "$URL" ] && break
  kill -0 "$TUN" 2>/dev/null || { echo "cloudflared exited:"; cat "$LOG"; exit 1; }
  sleep 1
done
[ -n "$URL" ] || { echo "No tunnel address after 60 s. cloudflared said:"; cat "$LOG"; exit 1; }
rm -rf data
export PUBLIC_URL="$URL" PORT
npm run migrate --silent
echo "=================================================================="
echo " Public address : $URL"
echo " MCP URL        : $URL/mcp      <- paste this into Claude.ai"
echo " Sign-up page   : $URL/sign-in"
echo " (the invite code is printed just below)"
echo "=================================================================="
node --import tsx src/server.ts &
SRV=$!
wait "$SRV"
