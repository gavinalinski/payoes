# Deployment troubleshooting

Common issues encountered when deploying or operating Payoes.

## Container will not start

- Verify required environment variables are present on the host.
- Confirm `DOCKER_IMAGE` points to a tag that exists in your registry.
- Check `docker compose` logs for migration or port binding errors.

## Database connection failures

- Ensure `DATABASE_URL` matches the running PostgreSQL instance.
- When using Docker Compose, host ports must align with `POSTGRES_PORT`.
- Run migrations after the database container is healthy.

## Object storage errors

- Validate `S3_ENDPOINT`, credentials, and bucket name.
- Confirm the public URL used for uploaded assets matches your CDN or R2 configuration.

## Stellar settlement delays

- Review Horizon connectivity and network passphrases for the target environment.
- Inspect worker logs for SSE or polling errors.
- Confirm contract IDs in environment variables match deployed Soroban artifacts.

## CI/CD

- GitHub Actions secrets must mirror production requirements documented in `docs/deploy/github-secrets.md`.
- Re-run the workflow after updating secrets; some jobs cache credentials at job start.

For additional context, see `docs/deploy/production.md`.
