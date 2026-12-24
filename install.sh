#!/usr/bin/env bash
# One-step installer for macOS and Linux: installs npm dependencies, Ollama (if missing),
# starts Ollama, pulls the local model (default qwen3.5:2b), and verifies the app.
set -euo pipefail

MODEL="${OLLAMA_MODEL:-qwen3.5:2b}"
OLLAMA_URL="${OLLAMA_URL:-http://127.0.0.1:11434}"
OLLAMA_URL="${OLLAMA_URL%/}"
cd "$(dirname "$0")"

echo "== AI Interactive Interface Setup =="

# 1. Check Node.js
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 18+ is required. Install it from https://nodejs.org and re-run ./install.sh." >&2
  exit 1
fi
echo "Node.js: $(node -v)"

# 2. Install npm dependencies
echo
echo "Installing desktop app dependencies (npm install)..."
npm install

# 3. Install Ollama if missing
if ! command -v ollama >/dev/null 2>&1; then
  echo
  echo "Installing Ollama..."
  if [[ "$(uname)" == "Darwin" ]] && command -v brew >/dev/null 2>&1; then
    brew install ollama
  else
    curl -fsSL https://ollama.com/install.sh | sh
  fi
fi
echo "Ollama: $(command -v ollama)"

# 4. Ensure Ollama service is running
ping_ollama() { curl -fsS --max-time 2 "$OLLAMA_URL/api/tags" >/dev/null 2>&1; }
if ! ping_ollama; then
  echo
  echo "Starting Ollama service..."
  nohup ollama serve >/tmp/ollama-setup.log 2>&1 &
  for _ in $(seq 1 30); do
    ping_ollama && break
    sleep 0.5
  done
  if ! ping_ollama; then
    echo "Ollama did not respond at $OLLAMA_URL. Open Ollama manually and re-run ./install.sh." >&2
    exit 1
  fi
fi
echo "Ollama service is running at $OLLAMA_URL"

# 5. Pull the model if missing
if ! ollama list | awk 'NR>1 {print $1}' | grep -Fxq "$MODEL"; then
  echo
  echo "Pulling Ollama model '$MODEL'..."
  ollama pull "$MODEL"
else
  echo "Ollama model '$MODEL' is already installed."
fi

# 6. Verify
echo
echo "Running verification checks (npm test)..."
npm test

echo
echo "Setup complete!"
echo "Run desktop app:    npm start"
echo "Build installer:    npm run dist"
