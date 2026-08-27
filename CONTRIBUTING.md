# Contributing to Payoes

Thank you for your interest in contributing. This document covers the basics for opening issues and pull requests.

## Before you start

- Search existing issues to avoid duplicates.
- For large changes, open an issue first so we can align on scope.
- Keep pull requests focused on a single topic when possible.

## Development setup

See [docs/development/local-setup.md](docs/development/local-setup.md) for environment setup and common commands.

## Pull requests

- Use clear English titles and descriptions.
- Link related issues when applicable.
- Run relevant checks locally before requesting review:
  - `npm run lint`
  - `npm run test:contracts` (when touching Soroban contracts)
  - `npm run test:zk` (when touching shielded checkout artifacts)

## Code style

- Match the surrounding code and naming conventions in each package.
- Prefer small, reviewable diffs over large refactors unless discussed in advance.

## Security

Please do not open public issues for security vulnerabilities. See [SECURITY.md](SECURITY.md).
