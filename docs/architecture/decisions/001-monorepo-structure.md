# ADR 001: Monorepo structure

## Status

Accepted

## Context

Payoes ships a merchant dashboard, public checkout flows, SDK packages, email templates, documentation, and Soroban contracts. These components evolve together during payment feature work.

## Decision

Use an npm workspaces monorepo with:

- `apps/web` for the Next.js application
- `packages/*` for shared libraries and SDK code
- `contracts/*` for Soroban crates and tests
- `docs/` for operator and architecture documentation

## Consequences

- Shared tooling and scripts live at the repository root.
- Cross-package changes can land in a single pull request.
- CI must target the relevant workspace or contract crate for each change.
