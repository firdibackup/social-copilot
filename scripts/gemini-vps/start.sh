#!/usr/bin/env bash
# Starts Google Gemini VPS (Gemini-FastAPI) signed in with the cookie the admin saved on Admin > Saluran gambar.
# The worker writes that cookie to $GEMINI_VPS_COOKIE_FILE and restarts this script through pm2:
#   pm2 start scripts/gemini-vps/start.sh --name gemini-vps
# Needs GEMINI_VPS_HOME (the Gemini-FastAPI checkout, with its venv in .venv) and GEMINI_VPS_CONFIG (config.yaml:
# host 127.0.0.1, port, api_key = the worker's GEMINI_VPS_KEY, `clients: []`). The cookie is never printed.
set -euo pipefail

: "${GEMINI_VPS_HOME:?GEMINI_VPS_HOME belum diisi}"
: "${GEMINI_VPS_CONFIG:?GEMINI_VPS_CONFIG belum diisi}"
: "${GEMINI_VPS_COOKIE_FILE:?GEMINI_VPS_COOKIE_FILE belum diisi}"

export CONFIG_PATH="$GEMINI_VPS_CONFIG"
# Gemini-FastAPI adds client 0 from these (app/utils/config.py) and refuses to start without a client. Without a
# cookie it runs as a guest, which can't draw, so the admin page asks for one.
export CONFIG_GEMINI__CLIENTS__0__ID=akun-1
if [ -s "$GEMINI_VPS_COOKIE_FILE" ]; then
  CONFIG_GEMINI__CLIENTS__0__COOKIES="$(cat "$GEMINI_VPS_COOKIE_FILE")"
  export CONFIG_GEMINI__CLIENTS__0__COOKIES
fi

cd "$GEMINI_VPS_HOME"
# serve.py runs run.py with the /carousely/usage route added; it imports Gemini-FastAPI's `app` from here.
export PYTHONPATH="$GEMINI_VPS_HOME"
exec .venv/bin/python "$(dirname "$(readlink -f "$0")")/serve.py"
