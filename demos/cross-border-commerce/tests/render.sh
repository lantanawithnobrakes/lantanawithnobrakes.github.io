#!/bin/sh
# Render the dashboard with headless Chrome. Usage: tests/render.sh OUT.png [WIDTH] [HEIGHT] [light|dark] [SCALE] [URL-suffix]
CH="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
W="${2:-1440}"; H="${3:-900}"; MODE="${4:-light}"; SCALE="${5:-1}"
PREF=1; [ "$MODE" = "dark" ] && PREF=0
"$CH" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor="$SCALE" \
  --blink-settings=preferredColorScheme=$PREF --window-size="$W,$H" \
  --screenshot="$1" "file://$HERE/index.html$6" 2>/dev/null | tail -1
