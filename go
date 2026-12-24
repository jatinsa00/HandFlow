#!/bin/bash
# Starts the AI interactive interface on port $PORT (default 4817) and opens it in Chrome.
# Mac and Linux. On Windows run "node server.mjs" instead.
# Safe to run again: a running copy of this server is stopped and replaced,
# so the page always runs the current code. NO_OPEN=1 skips opening the browser.
# "./go stop" stops the server.
set -euo pipefail

PORT="${PORT:-4817}"
DIR="$(cd "$(dirname "$0")" && pwd)"
LOG="${TMPDIR:-/tmp}/gesture-presenter-$PORT.log"
URL="http://localhost:$PORT"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js not found. Install Node 18 or newer from https://nodejs.org and run ./go again." >&2
  exit 1
fi
if ! command -v curl >/dev/null 2>&1; then
  echo "curl not found. Install curl, or start the app with: node server.mjs" >&2
  exit 1
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if (( NODE_MAJOR < 16 )); then
  echo "Node $(node -v) is too old. Install Node 18 or newer from https://nodejs.org." >&2
  exit 1
fi

ping_server() { curl -s --max-time 1 "$URL/api/ping" 2>/dev/null || true; }

# Stops a running copy of this app on $PORT, if there is one.
stop_server() {
  local running old_pid
  running="$(ping_server)"
  [[ "$running" == *gesture-presenter* ]] || return 0
  old_pid="$(echo "$running" | sed -E 's/.*"pid":([0-9]+).*/\1/')"
  kill "$old_pid" 2>/dev/null || true
  for _ in $(seq 1 50); do [[ -z "$(ping_server)" ]] && break; sleep 0.1; done
}

if [[ "${1:-}" == "stop" ]]; then
  stop_server
  echo "AI interactive interface stopped."
  exit 0
fi

stop_server
if command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $PORT is used by another program. Stop it, or run: PORT=4818 ./go" >&2
  exit 1
fi

PORT="$PORT" nohup node "$DIR/server.mjs" >"$LOG" 2>&1 &

for _ in $(seq 1 50); do
  [[ "$(ping_server)" == *gesture-presenter* ]] && break
  sleep 0.1
done
if [[ "$(ping_server)" != *gesture-presenter* ]]; then
  echo "Server did not start. What it said:" >&2
  cat "$LOG" >&2
  exit 1
fi

echo "AI interactive interface running at $URL"
if ! command -v ollama >/dev/null 2>&1; then
  echo "Ollama not found. Music mode and the built in diagrams work. Install Ollama from https://ollama.com and run 'ollama pull qwen3.5:2b' to ask your own questions."
fi
echo "Stop it with: ./go stop"

if [[ "${NO_OPEN:-0}" != "1" ]]; then
  if [[ "$(uname)" == "Darwin" ]]; then
    open -a "Google Chrome" "$URL" 2>/dev/null || open "$URL" || true
  else
    opened=0
    for b in google-chrome google-chrome-stable chromium chromium-browser; do
      if command -v "$b" >/dev/null 2>&1; then
        nohup "$b" "$URL" >/dev/null 2>&1 &
        opened=1
        break
      fi
    done
    if [[ "$opened" == 0 ]]; then
      xdg-open "$URL" >/dev/null 2>&1 || echo "Open $URL in Chrome."
    fi
  fi
fi
