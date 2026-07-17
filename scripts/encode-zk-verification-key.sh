#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

VK_JSON="${1:-${REPO_ROOT}/apps/web/public/zk/verification_key.json}"

if [[ ! -f "${VK_JSON}" ]]; then
  echo "Verification key not found at ${VK_JSON}" >&2
  echo "Run ./scripts/sync-zk-artifacts.sh first." >&2
  exit 1
fi

node "${SCRIPT_DIR}/lib/encode-zk-vk.mjs" "${VK_JSON}"
