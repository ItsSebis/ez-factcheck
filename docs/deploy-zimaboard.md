# Deploy on a ZimaBoard / ZimaOS (or CasaOS)

> Not tested on a real ZimaBoard. The compose file is validated with `docker compose config` and the image is tested on x86-64 Docker; the menu names below follow the ZimaOS and CasaOS documentation and may differ in your version.

ZimaOS and CasaOS run apps as Docker containers and can import a compose file. EZ-Factcheck ships one: `deploy/zimaos-compose.yml`. It sets the app's name, icon-less tile, port, description (English and German), a data folder, and drops all extra container privileges.

**HTTPS is required for a public instance:** API keys travel in request headers. For use inside your home network only, plain HTTP on the local address is acceptable; do not forward the port to the internet.

## 1. Import

1. Open the dashboard, then the App Store, then **Custom Install** (the "+" button), then **Import**.
2. Paste the content of `deploy/zimaos-compose.yml`.
3. Before you install, replace `ghcr.io/OWNER/ez-factcheck:latest` with the real image name (the GitHub account or organisation that publishes it).
4. Install. The app appears on the dashboard and opens `http://<zimaboard>:8788`.

The data folder `/DATA/AppData/ez-factcheck/data` holds share links and the suggestion queue. The image supports `linux/amd64` and `linux/arm64`, so it runs on a ZimaBoard (x86-64) and on ARM boards.

## 2. Use it from outside your network

Use a reverse proxy or a tunnel with HTTPS; see `docs/deploy-proxmox.md`, sections 3 to 6 (Caddy, Nginx Proxy Manager, Cloudflare Tunnel, `TRUSTED_PROXY_HOPS`, logs, Imprint and privacy page). Then add `TRUSTED_PROXY_HOPS=1` (or the right number) to the app's environment in the dashboard.

## 3. Settings

Everything is optional. In the app's settings in the dashboard you can add environment variables from `.env.example`. Keep `HOSTED_MODE=false`: visitors bring their own keys and nothing is paid from your accounts.
