#!/usr/bin/env bash
# Run the lab in WebKitGTK MiniBrowser (Ubuntu package webkit2gtk-driver) under Xvfb.
# Needs root and setup-net.sh up. Writes results/webkitgtk.json.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
mini=/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser
node "$here/server.mjs" --dns --expect 1 &
srv=$!
sleep 1
env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY -u no_proxy -u NO_PROXY \
  xvfb-run -a "$mini" "https://lab.test:8443/lab.html?engine=webkitgtk&n=${N:-8}" >/dev/null 2>&1 &
br=$!
wait "$srv" || true
pkill -P "$br" 2>/dev/null || true; kill "$br" 2>/dev/null || true
pkill -f MiniBrowser 2>/dev/null || true
