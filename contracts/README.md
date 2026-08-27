# Payoes Soroban Contracts

Cargo workspace for Payoes on-chain smart contracts.

## Layout

```text
contracts/
├── Cargo.toml          # workspace manifest
├── Makefile
├── payoes/             # payment router + escrow settlement
│   ├── src/
│   └── test_snapshots/
└── shielded-pool/      # ZK shielded payment pool
    ├── src/
    ├── fixtures/
    └── test_snapshots/
```

## Crates

| Crate | Package name | Description |
|-------|--------------|-------------|
| [`payoes/`](payoes/) | `payoes` | Escrow deposits, settlement, refunds, and legacy direct `pay()` |
| [`shielded-pool/`](shielded-pool/) | `payoes-shielded-pool` | ZK shielded deposit/withdraw via Groth16 proofs |

## Commands

From `contracts/`:

```bash
make                              # test + build both crates
```

From the repo root:

```bash
npm run test:contracts            # cargo test for all Soroban crates
```

```bash
cargo test -p payoes
cargo test -p payoes-shielded-pool
stellar contract build --package payoes
stellar contract build --package payoes-shielded-pool
```

## WASM outputs

After build, artifacts land in:

- `target/wasm32v1-none/release/payoes.wasm`
- `target/wasm32v1-none/release/payoes_shielded_pool.wasm`

## Deploy

From the repo root:

```bash
npm run soroban:deploy                 # payoes contract
npm run soroban:deploy-shielded-pool   # shielded pool + verifying key
```

Scripts: [`scripts/soroban-deploy-contract.sh`](../scripts/soroban-deploy-contract.sh), [`scripts/soroban-deploy-shielded-pool.sh`](../scripts/soroban-deploy-shielded-pool.sh).

## Test snapshots

`test_snapshots/` files are **committed to git** on purpose. Soroban tests compare ledger state against these JSON baselines, similar to Jest snapshots or golden files.

- **Do not** add `test_snapshots/` to `.gitignore`.
- When contract behavior changes intentionally, update snapshots with `cargo test -p <crate>` and commit the new files.
- Ignoring them breaks CI regression checks and causes inconsistent results across machines.

## Related docs

- [Private payments guide](../apps/docs/guides/private-payments.mdx)
- [Soroban escrow setup](../apps/docs/local-setup/soroban-escrow-setup.mdx)
