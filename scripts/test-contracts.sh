#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONTRACTS_DIR="$ROOT_DIR/contracts"

echo "==> Running Soroban smart contract tests"
cd "$CONTRACTS_DIR"

if ! command -v cargo >/dev/null 2>&1; then
  echo "error: cargo is required but not installed" >&2
  exit 1
fi

cargo test --workspace

echo "==> All contract tests passed"
