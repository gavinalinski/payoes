# Production deploy

Payoes production runs on a single server with **Docker Compose**. Images are built in GitHub Actions (cloud), pushed to **Docker Hub**, then deployed by a **self-hosted runner** on the production server — no inbound SSH from GitHub required.

## Architecture

```
push main → CI → build-and-push (GitHub cloud → Docker Hub) → deploy (self-hosted runner on server)
```

| Component        | Location                                                     |
| ---------------- | ------------------------------------------------------------ |
| App images       | `docker.io/<username>/payoes:web-<tag>` and `:migrate-<tag>` |
| Postgres         | Server volume (`postgres_data`)                            |
| Secrets (`.env`) | `/opt/payoes/.env` only — never baked into images            |
| Deploy runner    | Self-hosted GitHub Actions runner (label `payoes-prod`)      |

**Tag strategy (Docker Hub):** one repository, two tag prefixes:

- `web-main`, `web-sha-<commit>` → service `web`
- `migrate-main`, `migrate-sha-<commit>` → service `web-migrate`

---

## One-time server setup

### 1. Prerequisites

- Ubuntu/Debian with Docker Engine + Compose v2
- Deploy user in the `docker` group (e.g. `indramahesa`)
- Outbound HTTPS to `hub.docker.com` and `github.com`
- Firewall: expose **80/443** for the app. Do **not** expose Postgres.

### 2. Deploy directory

```bash
sudo mkdir -p /opt/payoes
sudo chown $USER:$USER /opt/payoes
cd /opt/payoes
```

Create `.env` with production secrets (see `.env.example`). All `NEXT_PUBLIC_*` URLs go here; restart the web container after changes.

```bash
DOCKER_IMAGE=<your-dockerhub-username>/payoes
AUTH_SECRET=...
POSTGRES_PASSWORD=...
NEXT_PUBLIC_APP_URL=https://payoes.com
NEXT_PUBLIC_DOCS_URL=https://docs.payoes.com
NEXT_PUBLIC_GITHUB_URL=https://github.com/your-org/payoes
# ... other production env vars
```

### 3. Docker Hub login on server (once)

Private images require `docker login` on the server (or the runner passes credentials during deploy):

```bash
echo "<DOCKERHUB_READ_TOKEN>" | docker login -u <your-dockerhub-username> --password-stdin
```

### 4. Docker Hub repository

Create a **private** repository named `payoes` under your Docker Hub account.

---

## Self-hosted runner setup

The deploy job runs **on the production server** via a GitHub Actions runner. Install it once per server.

### 1. Register runner in GitHub

1. Open the repo on GitHub → **Settings** → **Actions** → **Runners**
2. Click **New self-hosted runner**
3. Choose **Linux** and follow the download steps on the server

### 2. Install on the server

Run as the deploy user (must be in the `docker` group):

```bash
sudo usermod -aG docker $USER
# log out and back in so group membership applies

mkdir -p ~/actions-runner && cd ~/actions-runner

# Download — use the exact URL from GitHub's runner setup page
curl -o actions-runner-linux-x64.tar.gz -L https://github.com/actions/runner/releases/download/v2.321.0/actions-runner-linux-x64-2.321.0.tar.gz
tar xzf actions-runner-linux-x64.tar.gz

# Configure — paste the token from GitHub (Settings → Actions → Runners → New)
./config.sh --url https://github.com/<org>/payoes --token <REGISTRATION_TOKEN> --labels payoes-prod --name payoes-prod

# Install and start as a service
sudo ./svc.sh install
sudo ./svc.sh start
sudo ./svc.sh status
```

**Important:** The runner must have the label **`payoes-prod`** (set via `--labels payoes-prod`). The deploy workflow uses `runs-on: [self-hosted, payoes-prod]`.

### 3. Verify runner

In GitHub → **Settings** → **Actions** → **Runners**, the runner should show **Idle** with labels `self-hosted`, `Linux`, `payoes-prod`.

### 4. Runner maintenance

```bash
cd ~/actions-runner
sudo ./svc.sh stop
./config.sh remove --token <REMOVAL_TOKEN>
# Re-register if needed, or update:
sudo ./svc.sh start
```

---

## GitHub secrets

See [github-secrets.md](./github-secrets.md). Only **Docker Hub** secrets are required — no SSH secrets.

| Secret               | Used by                          |
| -------------------- | -------------------------------- |
| `DOCKERHUB_USERNAME` | Build (push) + deploy (pull)     |
| `DOCKERHUB_TOKEN`    | Build (push) + deploy (pull)     |

### GitHub environment: `production`

The deploy job uses `environment: production` so deployments appear under **Environments** in GitHub (with link to the live site).

**Deployment URL** (first match wins):

1. Repository variable `PRODUCTION_URL` (optional override in GitHub)
2. `NEXT_PUBLIC_APP_URL` from `/opt/payoes/.env` on the server (read by the self-hosted runner)
3. Fallback: `https://payoes.com`

To set the URL via GitHub only: **Settings → Secrets and variables → Actions → Variables** → add `PRODUCTION_URL=https://payoes.com`.

To set via server env: add `NEXT_PUBLIC_APP_URL=https://payoes.com` to `/opt/payoes/.env` (also used by the app at runtime).

---

## Deploy flow

1. Push to `main` runs **CI** (`.github/workflows/ci.yml`).
2. On CI success, **Deploy** builds and pushes images to Docker Hub (GitHub cloud).
3. The **deploy** job runs on the self-hosted runner: copies compose + script to `/opt/payoes`, then runs `./deploy.sh deploy` with `IMAGE_TAG=sha-<commit>`.

Manual deploy: **Actions → Deploy → Run workflow** (optional `image_tag` override).

---

## Manual deploy / rollback

On the server:

```bash
cd /opt/payoes

IMAGE_TAG=sha-<commit> ./deploy.sh deploy
./deploy.sh rollback
./deploy.sh rollback sha-<previous-commit>
./deploy.sh status
```

Last successful deploy tag is stored in `/opt/payoes/.last-good-tag`.

---

## Troubleshooting

| Symptom | Fix |
| ------- | --- |
| Deploy job queued forever | Runner offline — check `sudo ./svc.sh status` in `~/actions-runner` |
| Runner lacks `payoes-prod` label | Re-configure with `--labels payoes-prod` |
| `permission denied` on docker | Add user to `docker` group, restart runner service |
| `docker pull` unauthorized | Run `docker login` on server or check `DOCKERHUB_*` secrets |
| `DOCKER_IMAGE` not set | Add to `/opt/payoes/.env` |
| Health check fails | Uses `NEXTJS_PORT` from `.env` — check `docker compose logs web` |
| Migrate fails | `POSTGRES_PASSWORD` must match existing volume |

---

## Database backup

```bash
docker exec payoes-prod-postgres pg_dump -U payoes payoes > backup-$(date +%F).sql
```

Schedule with cron and store off-box.
