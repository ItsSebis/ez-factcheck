#!/usr/bin/env bash
# After the cutover: checks the public address answers from THIS stack, not from Workers.
# Usage: ./verify.sh https://facts.sebis.net
set -eu
base="${1:?usage: verify.sh https://your-domain}"
echo "health:      $(curl -fsS "$base/api/health")"
cfg=$(curl -fsS "$base/api/config")
echo "config:      $cfg"
case "$cfg" in
  *'"urlInput":true'*) echo "OK: link input is on (a real Node process answers)";;
  *) echo "FAIL: link input is off: this looks like the Workers deployment, or the SSRF connector is off"; exit 1;;
esac
echo "Next, by hand: 12 checks in a minute from one browser must end with 'Too many checks' while a second"
echo "device is not affected (otherwise TRUSTED_PROXY_HOPS is wrong, see docs/deploy-homeserver-tunnel.md)."
