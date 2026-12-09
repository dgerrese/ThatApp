# #81 — remove the unused `that-app` network alias

**Date:** 2026-12-09
**Supersedes:** nothing
**Superseded by:** nothing

Ticket: https://github.com/dgerrese/ThatApp/issues/81. Stacked on #23's branch (PR #82), which wrote
the comment block this removes. One task.

## Task 1: delete the alias and its comment

**File:** `docker-compose.yml`, the `app` service: the comment about `.app` and HSTS and the
`networks: default: aliases: [that-app]` block (lines ~46–53 on this branch). The `that-e2e` alias on
`app-e2e` stays; if its own comment refers to `that-app`, reword only that reference.

**Evidence:** `git grep that-app -- ':!docs/'` prints nothing. `docker compose config` parses.
`make up` (read `THAT_PORT` from `.env`) serves `/api/health`, then `make down`; restore the
`node_modules` volume with `docker compose run --rm --no-deps web npm ci`. `make verify` and
`make test-e2e` pass.

Commit: `chore(compose): drop the that-app alias nothing uses (#81)`.
