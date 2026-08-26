#!/usr/bin/env bash
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
DEPLOY_DIR="${DEPLOY_DIR:-/opt/payoes}"
LAST_GOOD_TAG_FILE="${LAST_GOOD_TAG_FILE:-${DEPLOY_DIR}/.last-good-tag}"

# Health check hits the host-mapped port, which follows NEXTJS_PORT in .env.
resolve_health_url() {
  if [[ -n "${HEALTH_URL:-}" ]]; then
    return
  fi

  local port=""
  if [[ -f "${DEPLOY_DIR}/.env" ]]; then
    port="$(grep -E '^NEXTJS_PORT=' "${DEPLOY_DIR}/.env" | tail -n 1 | cut -d= -f2 | tr -d '[:space:]' || true)"
  fi

  HEALTH_URL="http://127.0.0.1:${port:-3000}/api/health"
}

die() {
  echo "$1" >&2
  exit 1
}

usage() {
  cat <<'EOF'
Production deploy helper for Payoes (Docker Hub images).

Usage:
  ./deploy.sh deploy
  ./deploy.sh rollback [IMAGE_TAG]
  ./deploy.sh status

Environment:
  IMAGE_TAG          Tag suffix (e.g. sha-<commit> or main) — compose adds web-/migrate- prefix
  DOCKER_IMAGE       Set in /opt/payoes/.env (e.g. username/payoes)
  DEPLOY_DIR         Deploy directory (default: /opt/payoes)
  COMPOSE_FILE       Compose file name inside DEPLOY_DIR
  DOCKERHUB_USERNAME Optional — used with DOCKERHUB_TOKEN for docker login
  DOCKERHUB_TOKEN    Optional — run docker login before pull if credentials not cached

Examples:
  IMAGE_TAG=sha-abc123 ./deploy.sh deploy
  ./deploy.sh rollback sha-previous-commit
EOF
}

require_compose() {
  if [[ ! -f "${DEPLOY_DIR}/${COMPOSE_FILE}" ]]; then
    die "Missing ${DEPLOY_DIR}/${COMPOSE_FILE}"
  fi

  if [[ ! -f "${DEPLOY_DIR}/.env" ]]; then
    die "Missing ${DEPLOY_DIR}/.env — copy production secrets before deploying"
  fi
}

maybe_docker_login() {
  if [[ -n "${DOCKERHUB_TOKEN:-}" && -n "${DOCKERHUB_USERNAME:-}" ]]; then
    export DOCKER_CONFIG="${DOCKER_CONFIG:-${DEPLOY_DIR}/.docker}"

    mkdir -p "${DOCKER_CONFIG}"

    echo "${DOCKERHUB_TOKEN}" | docker login \
      -u "${DOCKERHUB_USERNAME}" \
      --password-stdin
  fi
}

wait_for_health() {
  resolve_health_url
  echo "==> Waiting for health: ${HEALTH_URL}"

  local attempt
  for attempt in $(seq 1 30); do
    if curl -fsS "${HEALTH_URL}" >/dev/null 2>&1; then
      echo "Health check passed: ${HEALTH_URL}"
      return 0
    fi
    echo "Health check attempt ${attempt}/30..."
    sleep 2
  done

  die "Health check failed after deploy: ${HEALTH_URL}"
}

cmd_deploy() {
  require_compose

  if [[ -z "${IMAGE_TAG:-}" ]]; then
    die "Set IMAGE_TAG (e.g. sha-<commit> or main)"
  fi

  echo "==> Deploying IMAGE_TAG=${IMAGE_TAG}"
  cd "${DEPLOY_DIR}"

  maybe_docker_login
  echo "==> Pulling images"
  docker compose -f "${COMPOSE_FILE}" pull
  echo "==> Starting containers"
  docker compose -f "${COMPOSE_FILE}" up -d
  wait_for_health

  echo "${IMAGE_TAG}" > "${LAST_GOOD_TAG_FILE}"
  docker image prune -f --filter "until=72h" || true
  echo "Deploy complete."
}

cmd_rollback() {
  require_compose
  cd "${DEPLOY_DIR}"

  local tag="${1:-}"
  if [[ -z "${tag}" && -f "${LAST_GOOD_TAG_FILE}" ]]; then
    tag="$(cat "${LAST_GOOD_TAG_FILE}")"
  fi

  if [[ -z "${tag}" ]]; then
    die "Provide IMAGE_TAG argument or ensure ${LAST_GOOD_TAG_FILE} exists"
  fi

  export IMAGE_TAG="${tag}"
  echo "Rolling back to IMAGE_TAG=${IMAGE_TAG}"

  maybe_docker_login
  docker compose -f "${COMPOSE_FILE}" pull
  docker compose -f "${COMPOSE_FILE}" up -d
  wait_for_health

  echo "${IMAGE_TAG}" > "${LAST_GOOD_TAG_FILE}"
  echo "Rollback complete."
}

cmd_status() {
  cd "${DEPLOY_DIR}"
  docker compose -f "${COMPOSE_FILE}" ps
  if [[ -f "${LAST_GOOD_TAG_FILE}" ]]; then
    echo "Last good tag: $(cat "${LAST_GOOD_TAG_FILE}")"
  fi
}

main() {
  local command="${1:-}"
  case "${command}" in
    deploy)
      cmd_deploy
      ;;
    rollback)
      shift
      cmd_rollback "${1:-}"
      ;;
    status)
      cmd_status
      ;;
    -h|--help|help|"")
      usage
      ;;
    *)
      die "Unknown command: ${command}"
      ;;
  esac
}

main "$@"
