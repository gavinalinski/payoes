# GitHub Actions secrets checklist (SSH + Docker Hub deploy)

Repo admins must configure these under **Settings → Secrets and variables → Actions → Secrets**.

## Required secrets

| Secret | Description | How to obtain |
|--------|-------------|---------------|
| `DOCKERHUB_USERNAME` | Docker Hub username that owns the `payoes` image repo | Docker Hub account settings |
| `DOCKERHUB_TOKEN` | Docker Hub access token with **Read, Write, Delete** (CI push) | Docker Hub → Account Settings → Security → Access Tokens |
| `VPS_HOST` | VPS IP address or hostname | Your VPS provider |
| `VPS_USER` | SSH user for deploy (e.g. `deploy`) | Created on VPS |
| `VPS_SSH_KEY` | Private OpenSSH key (full PEM/OpenSSH format) | `ssh-keygen`; public half goes to VPS `authorized_keys` |

## Optional secrets

| Secret | Description | Default |
|--------|-------------|---------|
| `VPS_PORT` | SSH port | `22` |

## Setup order

1. Create private Docker Hub repo `payoes`.
2. Generate `DOCKERHUB_TOKEN` and add `DOCKERHUB_USERNAME` + `DOCKERHUB_TOKEN` to GitHub.
3. Prepare VPS: `/opt/payoes/.env` (copy from `.env.example`, including all `NEXT_PUBLIC_*` URLs), `docker login`, SSH public key.
4. Add `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY` (and `VPS_PORT` if not 22).
5. Run **Actions → Deploy → Run workflow** to verify end-to-end.

## Token scope notes

- **CI (`DOCKERHUB_TOKEN`):** needs write access to push `web-*` and `migrate-*` tags.
- **VPS (`docker login`):** a separate read-only token is sufficient for `docker pull` on the server.
