# Deploy with Docker (Proxmox VM or LXC, any Linux host)

EZ-Factcheck is one container: the API and the web app in one process, a SQLite file on a volume. It needs no key to start. Visitors bring their own (Settings page), so an open instance costs you nothing but the server.

**HTTPS is required for a public instance.** API keys travel in request headers on every check. Never expose the plain HTTP port to the internet.

## 1. Run it

```sh
git clone <this repository> && cd ez-factcheck
cp .env.example .env            # optional: every setting has a default
docker compose up -d --build    # builds the image locally; or use the published image (below)
curl http://localhost:8788/api/health
```

To use the published image instead of building, set `EZFC_IMAGE` (in `.env` or the shell) to `ghcr.io/<owner>/ez-factcheck:latest`. Images for `linux/amd64` and `linux/arm64` are built by the release workflow when a tag like `v0.1.0` is pushed.

The container runs as a non-root user with a read-only root filesystem and no extra capabilities. The only writable place is `/data` (share links and the suggestion queue, SQLite). Back that volume up if you care about share links; losing it only loses links.

## 2. Docker in a Proxmox VM or LXC

- **VM (recommended, simplest):** a small Debian or Ubuntu VM with Docker Engine. 1 vCPU and 512 MB of RAM are enough: the checks run at the model providers.
- **LXC:** works with Docker inside a **privileged** container, or an unprivileged one with `nesting=1` and `keyctl=1` enabled in the container's options. Docker in LXC can break after Proxmox or kernel updates; a VM avoids that.

## 3. Put HTTPS in front

Keep the app's port on localhost (`"127.0.0.1:8788:8788"` in `docker-compose.yml`) and let a reverse proxy or tunnel take the public traffic.

**Caddy** (gets certificates by itself):

```
check.example.org {
    reverse_proxy 127.0.0.1:8788
}
```

**Nginx Proxy Manager:** a proxy host for your domain to `http://<docker host>:8788`, with an SSL certificate and "Force SSL". Do not turn on "Block common exploits" body inspection or custom logging of headers.

**Cloudflare Tunnel (`cloudflared`):** a ready compose stack with the tunnel is in `deploy/homeserver/` (guide: [deploy-homeserver-tunnel.md](deploy-homeserver-tunnel.md)). By hand: point the tunnel's public hostname at `http://localhost:8788`. See also `docs/deploy-cloudflare.md` if you would rather run on Workers.

### Set `TRUSTED_PROXY_HOPS`

The rate limits work per visitor. Behind a proxy every request arrives from the proxy's address, so without the setting **all visitors share one limit**. Set `TRUSTED_PROXY_HOPS` to the number of proxies between the visitor and the app that you control, for example `1` for Caddy or Nginx alone, `2` for Cloudflare in front of Caddy. The app then takes the visitor's address from `X-Forwarded-For`, counted from the right, so a visitor cannot fake it by sending the header themselves. Check it: send 12 checks in a minute from one browser, and the 11th must be refused with "Too many checks", while a second device is not affected. If you set it too high, visitors can dodge the limit.

## 4. Keep keys out of your logs

Request headers carry the visitors' API keys. The app never logs them. Make sure your proxy does not either: do not enable request-header logging in Caddy, Nginx, Nginx Proxy Manager or `cloudflared`. A normal access log (address, path, status) is fine, but note that it contains share-link ids (`/api/share/<id>`), which work like passwords for that link: treat the log as private and rotate it.

## 5. Settings you may want

All in `.env.example`. The ones that matter for a public instance:

| Variable                                 | Default | Meaning                                                                                                                                          |
| ---------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TRUSTED_PROXY_HOPS`                     | 0       | See above. Set it behind any proxy or tunnel.                                                                                                    |
| `RATE_LIMIT_PER_MIN`, `RATE_LIMIT_BURST` | 10, 5   | Checks per minute and visitor.                                                                                                                   |
| `HOSTED_MODE`                            | false   | Leave it **false**. Visitors bring their own keys.                                                                                               |
| `SHARE_MAX_TTL_DAYS`                     | 30      | Longest life of a share link; `0` turns share links off.                                                                                         |
| `LEGAL_JSON` or `LEGAL_FILE`             | empty   | Operator details for the Imprint and privacy page (see below).                                                                                   |
| `SUGGEST_SOURCES`, `ADMIN_TOKEN`         | off     | Source suggestions and their admin page. Use a long random token and HTTPS only.                                                                 |
| `SEARXNG_ALLOW_PRIVATE`                  | off     | Lets users' SearXNG addresses point at private networks and localhost. Only for a server nobody but you can reach; see [searxng.md](searxng.md). |

## 6. Imprint and privacy page (public sites in Germany)

A public site needs an Impressum and a privacy policy. The pages exist at `#/legal` and are linked in the footer of every page; they show warning placeholders until you provide your own details. Copy `config/legal.example.json`, fill it in, and mount it:

```yaml
environment:
  LEGAL_FILE: /app/legal.json
volumes:
  - ./legal.json:/app/legal.json:ro
```

The privacy text describes what this software does. It is a template, not legal advice: have it checked against your own setup (your proxy, your hosting) before you go public.

## 7. Updating

```sh
git pull && docker compose up -d --build     # or: docker compose pull && docker compose up -d
```

Share links stay (they live on the volume). The source list is `config/sources.yaml`; to use your own, mount a file and set `SOURCES_FILE`.
