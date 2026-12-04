#!/usr/bin/env bash
# Rebuilds the web app's icon set from assets/icon-source/ezfc-icon-1024.png (needs ImageMagick).
#   bash scripts/make-icons.sh
# The source is full-bleed and its glyph sits inside the central 80%, so the same image serves as the
# "maskable" icon. Outputs go to apps/web/public/ and are committed.
set -euo pipefail
cd "$(dirname "$0")/.."
src=assets/icon-source/ezfc-icon-1024.png
out=apps/web/public
for s in 16 32 48; do convert "$src" -resize ${s}x${s} -strip "$out/favicon-$s.png"; done
convert "$out/favicon-16.png" "$out/favicon-32.png" "$out/favicon-48.png" "$out/favicon.ico"
rm "$out/favicon-16.png" "$out/favicon-48.png"
convert "$src" -resize 180x180 -strip "$out/apple-touch-icon.png"
convert "$src" -resize 192x192 -strip "$out/icon-192.png"
convert "$src" -resize 512x512 -strip "$out/icon-512.png"
cp "$out/icon-512.png" "$out/icon-maskable-512.png"
if command -v optipng >/dev/null; then optipng -quiet "$out"/*.png; fi
# The browser extension's toolbar and store icons.
for s in 16 48 128; do convert "$src" -resize ${s}x${s} -strip "apps/extension/public/icon-$s.png"; done
