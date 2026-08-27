# Git workflow

This document describes a lightweight workflow for contributing to Payoes.

## Branch naming

Use short, descriptive branch names:

- `fix/checkout-banner-copy`
- `feat/webhook-retry-docs`
- `chore/update-issue-templates`

## Commit messages

Write commit messages in English using conventional prefixes when helpful:

- `feat:` user-facing capability
- `fix:` bug fix
- `docs:` documentation only
- `chore:` tooling or maintenance
- `ci:` pipeline changes
- `test:` test-only changes

Keep the subject line under 72 characters and explain *why* in the body when needed.

## Pull request flow

1. Create a branch from `main`.
2. Make focused commits.
3. Push and open a pull request using the template.
4. Address review feedback with additional commits or a squash at merge time.

## Rebasing vs merging

Either approach is acceptable as long as history stays readable. Avoid force-pushing shared branches unless coordinated with reviewers.
