# Frequently asked questions

## General

**Is Payoes open source?**  
The repository contains application code, SDK packages, Soroban contracts, and supporting documentation. Deployment and operator credentials remain private to each environment.

**Which Stellar network should I use for testing?**  
Use testnet or sandbox-style configuration until you are ready for production settlement.

## Development

**Do I need Docker?**  
Docker is the simplest way to run PostgreSQL and S3-compatible storage locally, but you may substitute managed services if you update `.env` accordingly.

**Why does `npm run dev` build the SDK first?**  
The web app imports the workspace SDK package. The `predev` script ensures local packages are built before Next.js starts.

## Operations

**Where are production secrets documented?**  
See `docs/deploy/github-secrets.md` and `docs/deploy/production.md`.

**Who receives platform fees?**  
Fee recipients are configured on-chain for Soroban contracts and through environment variables for off-chain services. Refer to contract admin functions and deployment docs for details.

## Support

For product questions, use published documentation. For bugs and feature ideas, open a GitHub issue using the provided templates.
