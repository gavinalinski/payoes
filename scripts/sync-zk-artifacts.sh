#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
CIRCUIT_DIR="${REPO_ROOT}/circuits/withdraw"
PUBLIC_ZK_DIR="${REPO_ROOT}/apps/web/public/zk"

run() {
  echo "> $*"
  "$@"
}

run bash "${CIRCUIT_DIR}/build.sh"

mkdir -p "${PUBLIC_ZK_DIR}"

declare -a ARTIFACTS=(
  "withdraw.wasm"
  "withdraw_final.zkey"
  "verification_key.json"
)

for artifact in "${ARTIFACTS[@]}"; do
  cp "${CIRCUIT_DIR}/artifacts/${artifact}" "${PUBLIC_ZK_DIR}/${artifact}"
  echo "Copied ${artifact}"
done

echo "ZK artifacts synced to apps/web/public/zk/"
