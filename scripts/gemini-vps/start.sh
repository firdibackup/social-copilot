#!/usr/bin/env bash
# Starts Google Gemini VPS (Gemini-FastAPI) signed in with the cookie the admin saved on Admin > Saluran gambar.
# The worker writes that cookie to $GEMINI_VPS_COOKIE_FILE and restarts this script through pm2:
#   pm2 start scripts/gemini-vps/start.sh --name gemini-vps
# Needs GEMINI_VPS_HOME (the Gemini-FastAPI checkout, with its venv in .venv) and GEMINI_VPS_CONFIG (config.yaml:
# host 127.0.0.1, port, api_key = the worker's GEMINI_VPS_KEY). The cookie is never printed.
set -euo pipefail

: "${GEMINI_VPS_HOME:?GEMINI_VPS_HOME belum diisi}"
: "${GEMINI_VPS_CONFIG:?GEMINI_VPS_CONFIG belum diisi}"
: "${GEMINI_VPS_COOKIE_FILE:?GEMINI_VPS_COOKIE_FILE belum diisi}"

export CONFIG_PATH="$GEMINI_VPS_CONFIG"
if [ -s "$GEMINI_VPS_COOKIE_FILE" ]; then
  # No client without a cookie: the server then starts as a guest and the admin page asks for one.
  CONFIG_GEMINI__CLIENTS="$(python3 -c 'import json, sys; print(json.dumps([{"id": "akun-1", "cookies": open(sys.argv[1]).read().strip()}]))' "$GEMINI_VPS_COOKIE_FILE")"
  export CONFIG_GEMINI__CLIENTS
fi

cd "$GEMINI_VPS_HOME"
exec .venv/bin/python run.py
