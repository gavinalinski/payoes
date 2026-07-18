# VPS production deploy

Payoes production runs on a single VPS with **Docker Compose**. Images are built in GitHub Actions, pushed to **Docker Hub** (your account), and deployed over **SSH** — no self-hosted runner required.

## Architecture

```
push main → CI (npm build) → build-and-push (Docker Hub) → deploy (SSH from GitHub Actions)
```


| Component        | Location                                                     |
| ---------------- | ------------------------------------------------------------ |
| App images       | `docker.io/<username>/payoes:web-<tag>` and `:migrate-<tag>` |
| Postgres         | VPS volume (`postgres_data`)                                 |
| Secrets (`.env`) | VPS only — never baked into images                           |


**Tag strategy (Docker Hub free tier):** one private repository, two tag prefixes:

- `web-main`, `web-sha-<commit>` → service `web`
- `migrate-main`, `migrate-sha-<commit>` → service `web-migrate`



## One-time VPS setup



### 1. Prerequisites

- Ubuntu/Debian with Docker Engine + Compose v2
- User in the `docker` group (dedicated `deploy` user recommended)
- Outbound HTTPS to `hub.docker.com`
- Firewall: expose **80/443** (and SSH). Do **not** expose Postgres.



### 2. Deploy directory

```bash
sudo mkdir -p /opt/payoes
sudo chown $USER:$USER /opt/payoes
cd /opt/payoes
```

Create `.env` with production secrets. **All app configuration** (including `NEXT_PUBLIC_*` URLs) lives here. The web container reads them at runtime; no GitHub Variables needed for public URLs.

```bash
# Docker Hub image (no registry prefix)
DOCKER_IMAGE=<your-dockerhub-username>/payoes

# App secrets and public URLs
AUTH_SECRET=...
POSTGRES_PASSWORD=...
NEXT_PUBLIC_APP_URL=https://payoes.com
NEXT_PUBLIC_DOCS_URL=https://docs.payoes.com
NEXT_PUBLIC_GITHUB_URL=https://github.com/your-org/payoes
# ... other production env vars (see .env.example)
```

The deploy workflow copies `docker-compose.prod.yml` and `vps-deploy.sh` on each deploy.

### 3. Docker Hub login on VPS (recommended, once)

Create a Docker Hub access token with **Read** permission, then on the VPS:

```bash
echo "<DOCKERHUB_READ_TOKEN>" | docker login -u <your-dockerhub-username> --password-stdin
```

Credentials are stored in `~/.docker/config.json`. Alternatively, pass `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` when running `vps-deploy.sh` manually.

### 4. SSH deploy key

On your machine, generate a dedicated key (no passphrase for CI):

```bash
ssh-keygen -t ed25519 -f payoes-deploy -C "github-actions-payoes"
```

On the VPS, add the **public** key to the deploy user:

```bash
mkdir -p ~/.ssh && chmod 700 ~/.ssh
echo "<contents-of-payoes-deploy.pub>" >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
```

Store the **private** key as GitHub secret `VPS_SSH_KEY`.

**Hardening (recommended):**

- Use a non-root deploy user with `docker` group access only
- Restrict SSH key in `authorized_keys` with `command=`, `from=`, or `restrict` options if possible
- Keep port 22 filtered (fail2ban, allowlist IPs if feasible)



### 5. Docker Hub repository

In Docker Hub, create a **private** repository named `payoes` under your account.

The first successful GitHub Actions deploy will push:

- `<username>/payoes:web-main`
- `<username>/payoes:migrate-main`
- `<username>/payoes:web-sha-<commit>`
- `<username>/payoes:migrate-sha-<commit>`



## GitHub repository configuration

See [github-secrets.md](./github-secrets.md) for the full secrets checklist. **No repository variables are required** for public URLs: set `NEXT_PUBLIC_*` values in `/opt/payoes/.env` on the VPS and restart the web container after changes.


## Deploy flow

1. Push to `main` runs **CI** (`.github/workflows/ci.yml`).
2. On CI success, **Deploy** (`.github/workflows/deploy.yml`) builds and pushes images to Docker Hub.
3. Deploy job SCPs compose + script to VPS, then SSH runs `vps-deploy.sh deploy` with `IMAGE_TAG=sha-<commit>`.

Manual deploy: **Actions → Deploy → Run workflow** (optional `image_tag` override).

## Manual deploy / rollback

```bash
cd /opt/payoes

# Deploy a specific tag
IMAGE_TAG=sha-<commit> ./vps-deploy.sh deploy

# Rollback to last known good tag
./vps-deploy.sh rollback

# Rollback to explicit tag
./vps-deploy.sh rollback sha-<previous-commit>

# Status
./vps-deploy.sh status
```

Last successful deploy tag is stored in `/opt/payoes/.last-good-tag`.

## Disk cleanup

Post-deploy prune (in `vps-deploy.sh`):

```bash
docker image prune -f --filter "until=72h"
```

Optional weekly cron:

```bash
0 3 * * 0 docker image prune -af --filter "until=168h"
```



## Security notes

- Deploy runs on `ubuntu-latest` via SSH — no self-hosted runner on VPS.
- Workflow files live in the GitHub repo; repo admins can change deploy commands. Use a limited VPS user and SSH key scoped to deploy only.
- Do not commit `.env` or operator keys to git.
- Docker Hub images are owned by **your** Docker Hub account, independent of the GitHub repo owner.



## Troubleshooting


| Symptom                       | Fix                                                          |
| ----------------------------- | ------------------------------------------------------------ |
| SSH connection refused        | Check `VPS_HOST`, `VPS_PORT`, firewall, `sshd` status        |
| Permission denied (publickey) | Verify `VPS_SSH_KEY` matches `authorized_keys` on VPS        |
| `docker pull` unauthorized    | Re-run `docker login` on VPS; check private repo access      |
| `DOCKER_IMAGE` not set        | Add `DOCKER_IMAGE=username/payoes` to `/opt/payoes/.env`     |
| Migrate fails                 | Check `POSTGRES_PASSWORD` matches existing volume            |
| Health check fails            | `docker compose -f docker-compose.prod.yml logs web`         |
| Wrong docs/GitHub links       | Set `NEXT_PUBLIC_*` in `/opt/payoes/.env`, then `docker compose -f docker-compose.prod.yml up -d web` (no rebuild needed) |
| Docker Hub rate limit         | Log in on VPS; avoid excessive pulls; consider Pro if needed |




## Database backup (recommended)

```bash
docker exec payoes-prod-postgres pg_dump -U payoes payoes > backup-$(date +%F).sql
```

Schedule with cron and store off-box.