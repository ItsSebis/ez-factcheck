#!/usr/bin/env bash
# Chrome Web Store promo tiles from the brand icon (needs ImageMagick and the Liberation Sans fonts).
#   bash scripts/make-store-assets.sh
# Writes assets/store/promo-small-440x280.png and promo-marquee-1400x560.png. The icon's own
# background is the same blue as the tile, so it blends in. English text: the store listing's
# first language; make a second pair with other text for a German listing if you want one.
set -euo pipefail
cd "$(dirname "$0")/.."
src=assets/icon-source/ezfc-icon-1024.png
out=assets/store
bg='#0d3186'
bold=Liberation-Sans-Bold
reg=Liberation-Sans
mkdir -p "$out"

# Small tile 440x280: icon on top, name and one line below.
convert -size 440x280 "xc:$bg" \
  \( "$src" -resize 130x130 \) -gravity north -geometry +0+28 -composite \
  -gravity north -font "$bold" -pointsize 40 -fill white -annotate +0+170 "EZ-Factcheck" \
  -font "$reg" -pointsize 18 -fill '#cdd9f5' -annotate +0+222 "Check claims against reliable sources" \
  -alpha off -depth 8 -strip "$out/promo-small-440x280.png"

# Marquee 1400x560: icon left, text right.
convert -size 1400x560 "xc:$bg" \
  \( "$src" -resize 400x400 \) -gravity west -geometry +140+0 -composite \
  -gravity northwest -font "$bold" -pointsize 96 -fill white -annotate +620+150 "EZ-Factcheck" \
  -font "$reg" -pointsize 38 -fill '#cdd9f5' -annotate +624+290 "Facts and opinions, separated." \
  -annotate +624+345 "Every verdict backed by a quoted source." \
  -annotate +624+400 "Bring your own API key." \
  -alpha off -depth 8 -strip "$out/promo-marquee-1400x560.png"
