#!/usr/bin/env bash
# Checks that everything the stack needs is in place before `docker compose up -d`.
# Changes nothing. Run it in this folder.
set -u
cd "$(dirname "$0")"
bad=0
fail() { echo "MISSING: $1"; bad=1; }

[ -f legal.json ] || fail "legal.json (copy ../../config/legal.example.json and fill in your Impressum details; a missing file would make Docker create a folder of that name)"
# The app refuses to start while the template placeholders are still in the file.
[ -f legal.json ] && grep -qi "REPLACE" legal.json && fail "real values in legal.json (it still contains REPLACE placeholders, and the app refuses to start with them)"
[ -f cloudflared/config.yml ] || fail "cloudflared/config.yml (copy config.yml.example, set the tunnel id)"
if [ -f cloudflared/config.yml ]; then
  id=$(sed -n 's/^tunnel: *//p' cloudflared/config.yml | head -1)
  case "$id" in ""|TUNNEL_ID) fail "a real tunnel id in cloudflared/config.yml" ;; esac
  [ -f "cloudflared/$id.json" ] || fail "cloudflared/$id.json (the credentials file from 'cloudflared tunnel create')"
  [ -f "cloudflared/$id.json" ] && [ "$(stat -c %a "cloudflared/$id.json")" != "644" ] && \
    echo "NOTE: the cloudflared container runs as a non-root user; if the tunnel cannot read the credentials, run: chmod 644 cloudflared/$id.json"
fi
docker compose config -q 2>/dev/null || fail "a valid compose file (docker compose config)"
[ $bad -eq 0 ] && echo "OK: ready for 'docker compose up -d'" || exit 1
