# ADR 002: Stellar network separation

## Status

Accepted

## Context

Payoes interacts with Stellar for asset movement, trustlines, and Soroban contract calls. Test and production environments must not share configuration accidentally.

## Decision

Separate network configuration through environment variables and deployment profiles:

- Local and sandbox flows use test credentials and testnet-compatible settings.
- Production deploys require explicit contract IDs, passphrases, and secrets provisioned on the host.

## Consequences

- Operators must verify network values during deployment.
- Documentation and checklists emphasize double-checking passphrases and contract IDs.
- Contract upgrades remain an explicit, reviewed operation.
