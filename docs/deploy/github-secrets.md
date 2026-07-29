# GitHub Actions secrets (Docker Hub + self-hosted deploy)

Configure under **Settings → Secrets and variables → Actions → Secrets**.

## Required secrets

| Secret | Description | How to obtain |
|--------|-------------|---------------|
| `DOCKERHUB_USERNAME` | Docker Hub username that owns the `payoes` image repo | Docker Hub account settings |
| `DOCKERHUB_TOKEN` | Docker Hub access token with **Read, Write, Delete** | Docker Hub → Account Settings → Security → Access Tokens |

## Optional variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PRODUCTION_URL` | Live site URL shown on GitHub **Environments → production** | Read from `NEXT_PUBLIC_APP_URL` in `/opt/payoes/.env`, else `https://payoes.com` |

Set under **Settings → Secrets and variables → Actions → Variables** if you want the GitHub deployment link without relying on server `.env`.

| Secret | Reason |
|--------|--------|
| `VPS_HOST` | Deploy uses self-hosted runner — no SSH from GitHub |
| `VPS_USER` | Same |
| `VPS_SSH_KEY` | Same |
| `VPS_PORT` | Same |
| `GHCR_READ_TOKEN` | Replaced by Docker Hub |

## Setup order

1. Create private Docker Hub repo `payoes`.
2. Add `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` to GitHub Secrets.
3. Prepare server: `/opt/payoes/.env`, `docker login`, install self-hosted runner with label `payoes-prod`.
4. Run **Actions → Deploy → Run workflow** to verify end-to-end.

## Token scope notes

- **Build job (GitHub cloud):** token needs write access to push `web-*` and `migrate-*` tags.
- **Deploy job (self-hosted runner):** same secrets used for `docker pull` if the server is not already logged in via `docker login`.
