# Local development

This guide covers a typical local setup for the Payoes monorepo.

## Prerequisites

- Node.js 20+
- Docker (recommended for PostgreSQL and object storage)
- Rust toolchain (only required for Soroban contract work)

## First-time setup

1. Copy environment variables:

   ```bash
   cp .env.example .env
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Start infrastructure services:

   ```bash
   npm run docker:up
   ```

4. Run database migrations:

   ```bash
   npm run db:migrate
   ```

5. Start the web app:

   ```bash
   npm run dev
   ```

The dashboard is usually available at `http://localhost:3000`.

## Useful commands

| Command | Purpose |
|---------|---------|
| `npm run lint` | Run web lint checks |
| `npm run test:contracts` | Run Soroban contract tests |
| `npm run test:zk` | Run zero-knowledge checkout tests |
| `npm run docs:dev` | Start Mintlify docs locally |
| `npm run docker:logs` | Tail web container logs |

## Troubleshooting

- If ports are already in use, adjust `NEXTJS_PORT`, `POSTGRES_PORT`, or related values in `.env`.
- After changing `.env`, restart the web process or Docker stack.
- For contract-specific setup, see `contracts/README.md` and `scripts/test-contracts.sh`.
