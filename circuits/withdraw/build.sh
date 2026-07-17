#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${SCRIPT_DIR}"

export PATH="${HOME}/.cargo/bin:${PATH}"

die() {
  echo "$1" >&2
  exit 1
}

ensure_circom() {
  if command -v circom >/dev/null 2>&1; then
    if circom --version 2>&1 | grep -qE 'circom compiler 2\.'; then
      return 0
    fi
    die "Found circom but it is not version 2.x. Install circom 2 with: cargo install --locked --git https://github.com/iden3/circom.git --tag v2.1.9 circom"
  fi

  if ! command -v cargo >/dev/null 2>&1; then
    die "Circom 2 is required. Install Rust/cargo, then run: cargo install --locked --git https://github.com/iden3/circom.git --tag v2.1.9 circom"
  fi

  echo "> Installing circom 2.1.9 via cargo (first run may take several minutes)..."
  cargo install --locked --git https://github.com/iden3/circom.git --tag v2.1.9 circom
}

if [[ ! -d node_modules ]]; then
  echo "> npm install"
  npm install
fi

ensure_circom

echo "> circom $(circom --version 2>&1 | head -n1)"
echo "> node build.mjs"
node build.mjs
