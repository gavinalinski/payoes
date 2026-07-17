#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
CONTRACTS_ROOT="${REPO_ROOT}/contracts"
SHIELDED_POOL_MANIFEST="${CONTRACTS_ROOT}/shielded-pool/Cargo.toml"
WASM_PATH="${CONTRACTS_ROOT}/target/wasm32v1-none/release/payoes_shielded_pool.wasm"
VK_JSON="${REPO_ROOT}/apps/web/public/zk/verification_key.json"

NETWORK="testnet"
OPERATOR_ACCOUNT=""
OPERATOR_SECRET_INPUT=""
SOURCE_ACCOUNT=""
TOKEN_CONTRACT_ID=""
USDC_ISSUER=""
USDC_ASSET_CODE="USDC"

die() {
  echo ""
  echo "$1" >&2
  exit 1
}

run() {
  echo ""
  echo "> $*"
  "$@"
}

usage() {
  cat <<'EOF'
Deploy and initialize the Payoes shielded pool contract (testnet-first).

Usage:
  ./scripts/soroban-deploy-shielded-pool.sh (--operator-account <name> | --operator-secret <key>) --source-account <name> [options]

Required (choose one operator auth mode):
  --operator-account <name>     Contract admin identity
  --operator-secret <key>       Contract admin secret key (Stellar S... strkey)

Also required:
  --source-account <name>       Identity that pays deploy transaction fees

Options:
  --network <name>              Stellar CLI network (default: testnet)
  --token-contract-id <id>      Soroban token contract for pool deposits
  --usdc-issuer <address>       Derive testnet USDC token contract when --token-contract-id is omitted
  --help                        Show this help

Examples:
  ./scripts/soroban-deploy-shielded-pool.sh \
    --operator-secret "$STELLAR_TESTNET_OPERATOR_SECRET" \
    --source-account payoes-funder \
    --usdc-issuer "$STELLAR_TESTNET_USDC_ISSUER"

Notes:
  - Run ./scripts/sync-zk-artifacts.sh before deploy so verification_key.json exists.
  - Default network is testnet. Do not pass --network mainnet unless you intend to deploy to mainnet.
EOF
}

validate_network() {
  local network="$1"
  local known_networks

  known_networks="$(stellar network ls 2>/dev/null || true)"
  if ! echo "${known_networks}" | grep -qx "${network}"; then
    die "Unknown network \"${network}\". Run: stellar network ls"
  fi
}

assert_identity_exists() {
  local identity="$1"
  local label="$2"

  if ! stellar keys public-key "${identity}" >/dev/null 2>&1; then
    die "Stellar identity \"${identity}\" not found for ${label}. Create it with: stellar keys generate --global ${identity}"
  fi
}

validate_operator_secret() {
  local secret="$1"
  if [[ ! "${secret}" =~ ^S[A-Z2-7]{55}$ ]]; then
    die "Invalid --operator-secret: expected a Stellar secret key (56 characters, starting with S)"
  fi
}

derive_public_key_from_secret() {
  local secret="$1"
  local sdk_dir=""

  if [[ -d "${REPO_ROOT}/node_modules/@stellar/stellar-sdk" ]]; then
    sdk_dir="${REPO_ROOT}/node_modules/@stellar/stellar-sdk"
  elif [[ -d "${REPO_ROOT}/apps/web/node_modules/@stellar/stellar-sdk" ]]; then
    sdk_dir="${REPO_ROOT}/apps/web/node_modules/@stellar/stellar-sdk"
  else
    die "Cannot derive public key from --operator-secret: run npm install, or use --operator-account"
  fi

  OPERATOR_SECRET_FOR_DERIVE="${secret}" node -e "
    const { Keypair } = require('${sdk_dir}');
    console.log(Keypair.fromSecret(process.env.OPERATOR_SECRET_FOR_DERIVE).publicKey());
  "
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --help|-h)
      usage
      exit 0
      ;;
    --operator-account)
      OPERATOR_ACCOUNT="$2"
      shift 2
      ;;
    --operator-secret)
      OPERATOR_SECRET_INPUT="$2"
      shift 2
      ;;
    --source-account)
      SOURCE_ACCOUNT="$2"
      shift 2
      ;;
    --network)
      NETWORK="$2"
      shift 2
      ;;
    --token-contract-id)
      TOKEN_CONTRACT_ID="$2"
      shift 2
      ;;
    --usdc-issuer)
      USDC_ISSUER="$2"
      shift 2
      ;;
    *)
      die "Unknown argument: $1"
      ;;
  esac
done

if [[ -z "${OPERATOR_ACCOUNT}" && -z "${OPERATOR_SECRET_INPUT}" ]]; then
  if [[ -n "${STELLAR_TESTNET_OPERATOR_SECRET:-}" ]]; then
    OPERATOR_SECRET_INPUT="${STELLAR_TESTNET_OPERATOR_SECRET}"
  fi
fi

if [[ -n "${OPERATOR_ACCOUNT}" && -n "${OPERATOR_SECRET_INPUT}" ]]; then
  die "Use only one of --operator-account or --operator-secret"
fi

if [[ -z "${OPERATOR_ACCOUNT}" && -z "${OPERATOR_SECRET_INPUT}" ]]; then
  usage
  die "One of --operator-account or --operator-secret is required"
fi

if [[ -z "${SOURCE_ACCOUNT}" ]]; then
  usage
  die "--source-account is required"
fi

if [[ "${NETWORK}" == "mainnet" ]]; then
  die "This helper is configured for testnet-first deploys. Remove this guard only when you intentionally deploy to mainnet."
fi

if ! command -v stellar >/dev/null 2>&1; then
  die "Stellar CLI is not installed. Install it from https://developers.stellar.org/docs/tools/cli"
fi

if [[ ! -f "${VK_JSON}" ]]; then
  die "Missing ${VK_JSON}. Run ./scripts/sync-zk-artifacts.sh first."
fi

validate_network "${NETWORK}"
assert_identity_exists "${SOURCE_ACCOUNT}" "source account"

if [[ -n "${OPERATOR_ACCOUNT}" ]]; then
  assert_identity_exists "${OPERATOR_ACCOUNT}" "operator"
  OPERATOR_SECRET="$(stellar keys secret "${OPERATOR_ACCOUNT}" -q)"
  OPERATOR_PUBLIC_KEY="$(stellar keys public-key "${OPERATOR_ACCOUNT}" -q)"
  OPERATOR_INVOKE_SOURCE="${OPERATOR_ACCOUNT}"
  OPERATOR_AUTH_LABEL="${OPERATOR_ACCOUNT}"
else
  validate_operator_secret "${OPERATOR_SECRET_INPUT}"
  OPERATOR_SECRET="${OPERATOR_SECRET_INPUT}"
  OPERATOR_PUBLIC_KEY="$(derive_public_key_from_secret "${OPERATOR_SECRET}")"
  OPERATOR_INVOKE_SOURCE="${OPERATOR_SECRET}"
  OPERATOR_AUTH_LABEL="(secret key)"
fi

if [[ -z "${TOKEN_CONTRACT_ID}" ]]; then
  if [[ -z "${USDC_ISSUER}" && -n "${STELLAR_TESTNET_USDC_ISSUER:-}" ]]; then
    USDC_ISSUER="${STELLAR_TESTNET_USDC_ISSUER}"
  fi
  if [[ -z "${USDC_ISSUER}" ]]; then
    die "Provide --token-contract-id or --usdc-issuer (or set STELLAR_TESTNET_USDC_ISSUER)"
  fi
  TOKEN_CONTRACT_ID="$(stellar contract id asset --asset "${USDC_ASSET_CODE}:${USDC_ISSUER}" --network "${NETWORK}")"
fi

SOURCE_PUBLIC_KEY="$(stellar keys public-key "${SOURCE_ACCOUNT}" -q)"

echo "Payoes shielded pool deploy"
echo "Network: ${NETWORK}"
echo "Operator auth: ${OPERATOR_AUTH_LABEL}"
echo "Operator public key: ${OPERATOR_PUBLIC_KEY}"
echo "Source account: ${SOURCE_ACCOUNT}"
echo "Source public key: ${SOURCE_PUBLIC_KEY}"
echo "Token contract: ${TOKEN_CONTRACT_ID}"

(
  cd "${CONTRACTS_ROOT}"
  run cargo test -p payoes-shielded-pool --manifest-path "${SHIELDED_POOL_MANIFEST}"
  run stellar contract build --manifest-path "${SHIELDED_POOL_MANIFEST}"
)

if [[ ! -f "${WASM_PATH}" ]]; then
  die "WASM not found at ${WASM_PATH}"
fi

if ! deploy_output="$(
  stellar contract deploy \
    --wasm "${WASM_PATH}" \
    --network "${NETWORK}" \
    --source-account "${SOURCE_ACCOUNT}" 2>&1
)"; then
  echo ""
  echo "${deploy_output}" >&2
  die "Contract deploy failed"
fi

echo "${deploy_output}"

CONTRACT_ID="$(echo "${deploy_output}" | grep -oE 'C[A-Z2-7]{55}' | tail -n 1 || true)"
if [[ -z "${CONTRACT_ID}" ]]; then
  die "Deploy succeeded but contract ID could not be parsed"
fi

run stellar contract invoke \
  --id "${CONTRACT_ID}" \
  --network "${NETWORK}" \
  --source-account "${OPERATOR_INVOKE_SOURCE}" \
  -- initialize \
  --admin "${OPERATOR_PUBLIC_KEY}" \
  --token "${TOKEN_CONTRACT_ID}" \
  --fee_recipient "${OPERATOR_PUBLIC_KEY}"

ENCODED_VK="$(bash "${SCRIPT_DIR}/encode-zk-verification-key.sh" "${VK_JSON}")"
ALPHA_G1="$(ENCODED_VK="${ENCODED_VK}" node -e 'const v=JSON.parse(process.env.ENCODED_VK); process.stdout.write(v.alpha_g1)')"
BETA_G2="$(ENCODED_VK="${ENCODED_VK}" node -e 'const v=JSON.parse(process.env.ENCODED_VK); process.stdout.write(v.beta_g2)')"
GAMMA_G2="$(ENCODED_VK="${ENCODED_VK}" node -e 'const v=JSON.parse(process.env.ENCODED_VK); process.stdout.write(v.gamma_g2)')"
DELTA_G2="$(ENCODED_VK="${ENCODED_VK}" node -e 'const v=JSON.parse(process.env.ENCODED_VK); process.stdout.write(v.delta_g2)')"
IC_JSON="$(ENCODED_VK="${ENCODED_VK}" node -e 'const v=JSON.parse(process.env.ENCODED_VK); process.stdout.write(JSON.stringify(v.ic))')"

run stellar contract invoke \
  --id "${CONTRACT_ID}" \
  --network "${NETWORK}" \
  --source-account "${OPERATOR_INVOKE_SOURCE}" \
  -- set_verifying_key \
  --alpha_g1 "${ALPHA_G1}" \
  --beta_g2 "${BETA_G2}" \
  --gamma_g2 "${GAMMA_G2}" \
  --delta_g2 "${DELTA_G2}" \
  --ic "${IC_JSON}"

echo ""
echo "Deploy and initialize complete."
echo ""
echo "SOROBAN_TESTNET_SHIELDED_POOL_CONTRACT_ID=${CONTRACT_ID}"
echo "STELLAR_TESTNET_OPERATOR_SECRET=${OPERATOR_SECRET}"
echo "TOKEN_CONTRACT_ID=${TOKEN_CONTRACT_ID}"
echo ""
echo "Add to apps/web/.env.local:"
echo "SOROBAN_TESTNET_SHIELDED_POOL_CONTRACT_ID=${CONTRACT_ID}"
