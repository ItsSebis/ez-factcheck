# Run it at home behind a Cloudflare Tunnel (instead of Workers)

Status: **prepared and tested locally, not yet cut over.** What was tested here is listed at the end; the Cloudflare steps (login, tunnel, DNS) can only be done with your account and are untested.

## 1. Evaluation: home server vs. staying on Workers

Why look at it: on Workers a check is limited by Cloudflare's per-invocation request cap (50 on the Free plan, 1000 on Paid; one long check makes about 100), and link/URL checking cannot work there because the protection against fetching private addresses needs control of the connection, which Workers do not give. A normal Node process has neither problem. The tunnel is an outbound connection from your machine, so no port is opened and the public name stays `facts.sebis.net`.

|                                           | Workers (now)                                                     | Home server + tunnel                                                                                 |
| ----------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Long checks (15 claims, 5,000 characters) | Fail or stop part-way on Free; fine on Paid ($5/month plus usage) | No ceiling from the platform                                                                         |
| Link/URL input                            | Not possible                                                      | Works (same code as the Docker image)                                                                |
| Uptime                                    | Cloudflare's edge                                                 | Your power, router, ISP, VM and updates. An outage takes the site down                               |
| Maintenance                               | None                                                              | Updates (`docker compose pull`), disk backups of share links, watching it                            |
| Cost                                      | $0 or about $5/month                                              | $0 for Cloudflare Tunnel; electricity and your hardware                                              |
| Share links                               | KV (Cloudflare)                                                   | SQLite file in a Docker volume (back it up)                                                          |
| Rate limits, claim cache                  | Per isolate (reset often, not shared)                             | One process: they hold as configured                                                                 |
| Attack surface                            | Cloudflare's                                                      | Your home network: a bug in the app or the fetcher is one hop from your LAN (see below)              |
| DDoS/WAF                                  | Cloudflare                                                        | Also Cloudflare: the tunnel traffic passes the same edge, so WAF and rate-limiting rules still apply |

**Recommendation: yes, make the home server the primary and keep the Worker as a manual fallback.** It removes the problem you actually hit, gives full feature parity, and costs nothing. The honest price is that uptime is now yours. Staying on Workers and paying for the Paid plan is the lower-effort alternative if you do not want to run anything: it fixes the long-check problem but never gives link input.

Things to know before you switch:

- **There is no automatic failover.** If the home server is down, the site is down until you either fix it or switch DNS to the Worker (section 5). A Worker on `workers.dev` is kept deployed so that switch takes minutes.
- **Existing share links on Workers do not move.** They live in Cloudflare KV; the home server has its own store. Links made before the cutover will answer "not found". If that matters, tell people, or do not cut over yet.
- **The home network is one hop away from a server that fetches URLs for strangers.** The app refuses private and loopback addresses at connect time (tested in the code), but defence in depth is cheap: run it on a VM or VLAN that cannot open connections to the rest of your LAN (a firewall rule on the router or the VM: allow internet, deny `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` from this machine except what Docker and DNS need). I did not test your network, so check the rule yourself by trying to fetch a LAN address through the app.
- **Cloudflare drops a connection that is silent for about 100 seconds.** Checks stream progress while they run, so this should not trigger, but a single very slow model call could. Not tested through a real tunnel: try a long speech once after the cutover.
- **Do not log request headers** in `cloudflared` or anywhere else: they carry visitors' API keys. The stack here does not.

## 2. What is in the repository

`deploy/homeserver/`:

| File                             | What it is                                                                                                                                                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker-compose.yml`             | The app (published image, no host port, read-only, no extra privileges, 512 MB limit, log rotation, `TRUSTED_PROXY_HOPS=1`) and `cloudflared` (reads `cloudflared/config.yml`). Only the tunnel can reach the app |
| `cloudflared/config.yml.example` | Ingress: `facts.sebis.net` to `http://ez-factcheck:8788`, everything else 404                                                                                                                                     |
| `.env.example`                   | Optional settings, image pinning                                                                                                                                                                                  |
| `preflight.sh`                   | Checks that `legal.json`, the tunnel config and credentials exist and are filled in. Changes nothing                                                                                                              |
| `verify.sh`                      | After the cutover: checks that a real Node process answers (`urlInput: true`)                                                                                                                                     |

Git-ignored on purpose: `legal.json`, `.env`, `cloudflared/config.yml`, `cloudflared/*.json`, `cloudflared/cert.pem`. They hold your details and the tunnel's identity.

The CI workflow keeps publishing the image on every `v*.*.*` tag (`ghcr.io/itssebis/ez-factcheck`, amd64 and arm64: a ZimaBoard is amd64). Nothing else in the repository needs to change for the app itself.

## 3. What only you can do

1. **A machine with Docker** (the Proxmox VM or the ZimaBoard; on ZimaOS use SSH, the compose file is plain Docker Compose).
2. **Your imprint details:** copy `config/legal.example.json` to `deploy/homeserver/legal.json` and fill it in. The app refuses to start while any `REPLACE` placeholder is left. This stays on the server and out of git.
3. **`cloudflared` login and tunnel creation** (your Cloudflare account; run in `deploy/homeserver`):

   ```sh
   mkdir -p cloudflared && chmod 777 cloudflared      # temporary, so the container user can write
   docker run -it --rm -v "$PWD/cloudflared:/home/nonroot/.cloudflared" cloudflare/cloudflared:latest tunnel login
   #   opens a URL: log in and pick the zone sebis.net. Writes cloudflared/cert.pem
   docker run -it --rm -v "$PWD/cloudflared:/home/nonroot/.cloudflared" cloudflare/cloudflared:latest tunnel create ez-factcheck
   #   prints the tunnel id and writes cloudflared/<ID>.json
   chmod 755 cloudflared; chmod 644 cloudflared/*.json
   cp cloudflared/config.yml.example cloudflared/config.yml     # then replace TUNNEL_ID (twice) with the id
   ```

4. **DNS and the cutover** (section 4). These change what the public sees.

## 4. Rehearse first, then cut over

**A. Rehearse on a test name (no downtime, nothing public changes).** Add this to `cloudflared/config.yml` above the 404 rule:

```yaml
- hostname: facts-test.sebis.net
  service: http://ez-factcheck:8788
```

```sh
./preflight.sh && docker compose up -d
docker compose run --rm cloudflared tunnel route dns ez-factcheck facts-test.sebis.net   # adds the DNS record
./verify.sh https://facts-test.sebis.net
```

Then by hand on `facts-test.sebis.net`: a real check with your keys, a link check, a share link, and the rate-limit test: 12 checks in a minute from one browser must end with "Too many checks" while a second device is not affected. If the second device is also limited, `TRUSTED_PROXY_HOPS` is wrong for your path. Also run the long Chrupalla speech once (the 100-second note above).

**B. Cutover (a short outage, a few minutes):** `facts.sebis.net` is currently a **Workers custom domain**; Cloudflare manages its DNS record, and a tunnel needs its own CNAME for the same name, so the Worker must let go first.

1. Dashboard, Workers & Pages, `ez-factcheck`, Settings, Domains & Routes: **delete** the custom domain `facts.sebis.net`. If a `facts` record is still in the zone's DNS afterwards, delete it.
2. `docker compose run --rm cloudflared tunnel route dns ez-factcheck facts.sebis.net`
3. `./verify.sh https://facts.sebis.net`. Check the site and the Impressum in a browser.
4. Remove the `facts-test` ingress rule and its DNS record when you are done.

**C. Make the Worker stop reclaiming the domain (commit this at cutover, not before).** `apps/api/wrangler.jsonc` has `routes: [{ pattern: "facts.sebis.net", custom_domain: true }]`, and the deploy workflow runs on every tag. I expect the next tag deploy to re-attach the domain to the Worker and take it back from the tunnel (not tested; treat it as certain). So at the cutover, change `wrangler.jsonc`:

```jsonc
  // Fallback only: the public domain points at the home server (docs/deploy-homeserver-tunnel.md).
  "workers_dev": true,
  // "routes": [{ "pattern": "facts.sebis.net", "custom_domain": true }],
```

The tag deploys then keep a working fallback at `https://ez-factcheck.<your-subdomain>.workers.dev` without touching `facts.sebis.net`. Do not make this change before step B: until the domain is released, removing the route from the file does not release it either way.

## 5. Falling back to Workers

If the home server is down and you cannot fix it soon:

1. `docker compose stop cloudflared` (if reachable), and in the dashboard DNS delete the `facts` CNAME that points to `<ID>.cfargotunnel.com`.
2. Re-add the custom domain: restore the `routes` entry in `wrangler.jsonc` and run the deploy workflow on the current tag (Actions, "Deploy to Cloudflare Workers", "Run workflow"), or add the domain in the dashboard under the Worker's Domains & Routes.
3. Moving back is the same in reverse (section 4 B).

The Worker has its limits (`WORKER_SUBREQUEST_LIMIT`, no link input). It is a fallback, not an equal.

## 6. Running it

- **Update:** `docker compose pull && docker compose up -d`. To roll back, set `EZFC_IMAGE=ghcr.io/itssebis/ez-factcheck:0.1.4` (a version tag) in `.env` and `up -d` again.
- **Start on boot:** the services use `restart: unless-stopped`; make sure Docker starts at boot on the machine (`systemctl enable docker`).
- **Backups:** the volume `ez-factcheck-home_ezfc-data` holds share links (`share.db`) and the suggestion queue. Share links expire (default maximum 30 days), so losing it is mild; back it up if you care.
- **Monitoring:** nothing watches the machine for you. A free external uptime check on `https://facts.sebis.net/api/health` tells you when it is down.
- **Logs:** `docker compose logs`. The app logs no text, keys or addresses; Docker keeps 3 files of 10 MB.
- **Cloudflare side:** your WAF and rate-limiting rules (dashboard, zone `sebis.net`) apply to the tunnel traffic too. A rule on `/api/check` and `/api/share` is a good second layer.
- **A token-based tunnel** (created in the Zero Trust dashboard, `cloudflared tunnel run --token ...`) is simpler to create but keeps the ingress rules in the dashboard instead of in this repository. This setup uses a locally managed tunnel so the routing is reviewable in git.

## 7. What was tested here, and what was not

Tested on this machine (Docker 29, amd64):

- `docker compose config` validates the stack; `preflight.sh` fails correctly without the files.
- The `cloudflared` ingress file validates with the real `cloudflare/cloudflared` image (`ingress validate`), and `facts.sebis.net` matches the rule to `http://ez-factcheck:8788`.
- The published image starts under this compose file (read-only, all capabilities dropped), becomes healthy, and reports `urlInput: true`. It refuses to start with the unfilled `legal.json` template, as intended.
- With `TRUSTED_PROXY_HOPS=1`, reached over the compose network the way the tunnel would: one visitor (by `X-Forwarded-For`) is rate-limited after the burst, a second visitor is not, and adding a fake entry on the left of the header does not dodge the limit.

**Not tested:** `cloudflared login`, tunnel creation, DNS routing, a real request through a tunnel, the 100-second idle behaviour, the Workers custom-domain release and re-attach, a Proxmox VM or ZimaBoard, and a firewall rule that isolates the LAN. Treat the rehearsal in section 4 A as the test.
