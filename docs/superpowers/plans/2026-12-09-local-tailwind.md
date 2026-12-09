# #68 — the web build runs only the installed Tailwind CLI

**Date:** 2026-12-09
**Supersedes:** nothing
**Superseded by:** nothing

Ticket: https://github.com/dgerrese/ThatApp/issues/68. One task.

## Task 1: `npx --no` in the one shared argument list

**File:** `web/build.mjs`.

All three Tailwind runs (lines ~138, ~144, ~208) already pass the shared `tailwindArgs` to `npx`.
Put npm's `--no` flag first in that array (`--no` makes `npx` refuse to install a package that is
not in `node_modules`), so the one constant covers all three runs. One short comment on why `--no`
is there. Nothing else changes.

**Evidence the report must show** (no Node on the host; use the `web` service):

1. RED-equivalent, before the change: with `@tailwindcss/cli` moved out of `node_modules`, show
   what `npm run build` does (it tries to fetch, or downloads). For example:
   `docker compose run --rm --no-deps web sh -c 'mv node_modules/@tailwindcss/cli /tmp/cli; npm run build; echo exit=$?; mv /tmp/cli node_modules/@tailwindcss/cli'`
   Restore the package in the same command, always.
2. After the change, the same command: the build fails with npx's refusal, non-zero exit, and
   nothing downloaded. Quote it.
3. Mutation: remove `--no`, rerun step 2's command, show it no longer refuses. Restore.
4. `make build-web`, `make up` (then `make down`), and `make verify` green.
5. After the evidence runs, `node_modules/@tailwindcss/cli` is back (`ls` it) — the named volume
   is shared with the dev stack.

Commit: `build(web): run only the installed Tailwind CLI, never download it (#68)`.

**As built:** `npx --no` still reached the registry on npm 11.19.0 (the implementer reproduced it: with the CLI absent, `npx --no -- @tailwindcss/cli` downloaded 4.3.5 and built). The build uses the issue's second option instead, `node_modules/.bin/tailwindcss`, as one shared constant.
