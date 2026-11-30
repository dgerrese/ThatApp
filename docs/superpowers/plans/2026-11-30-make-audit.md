# npm audit stays clean: `make audit` — Implementation Plan

**Date:** 2026-11-30
**Supersedes:** nothing
**Superseded by:** nothing

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `make audit` target runs `npm audit` in `web/` and in `.claude/e2e`, outside `make verify`.

**Architecture:** Two recipe lines in the `Makefile`, through the existing `web` and `playwright`
Compose services. No dependency changes: on 2026-11-30 `npm audit` already reports
`found 0 vulnerabilities` in `web/` (also with `--omit=dev`) and in `.claude/e2e`, because
Dependabot's #1–#5 (merged 2026-11-20) moved `happy-dom` to `^21.0.4` and fixed `js-yaml`,
`brace-expansion` and `source-map-js` in the lockfile.

**Tech Stack:** GNU make, Docker Compose, npm.

**Spec:** GitHub issue #22 (`gh issue view 22`).

## Global Constraints

- No Go, Node or npm on the host. Everything runs through `make` or `docker compose`.
- `make audit` is **not** a prerequisite of `make verify`, and CI does not run it — a new upstream
  advisory must never block an unrelated pull request (owner, 2026-10-26).
- No dependency updates in this ticket: no change to `web/package.json`, `web/package-lock.json`,
  `.claude/e2e/package.json` or its lockfile.
- Commit unsigned (`git -c commit.gpgsign=false commit …`) if signing fails. Never push.

## Review Focus

1. `make help` lists `audit` — the help grep only picks up `name: … ## text` lines.
2. `make audit` exits non-zero when either project has a finding, and the second project still
   runs when the first is clean (make stops at the first failing line — acceptable, the first
   failure is the signal).
3. `make audit` starts no app stack: `--no-deps` on the `playwright` run.
4. `npm audit` reads only the lockfile, so `audit` needs no `install-web` prerequisite.

---

### Task 1: `make audit` covers both projects

**Files:**
- Modify: `Makefile` (the `.PHONY` line, and a new `audit` target after `tsc`)

- [ ] **Step 1: RED**

Run `make audit`. Expected: `make: *** No rule to make target 'audit'.` Quote it.

- [ ] **Step 2: Add the target**

```make
audit: ## npm audit in web/ and the e2e rig (not part of verify)
	$(WEB) npm audit
	$(COMPOSE) --profile e2e run --rm --no-deps playwright npm audit
```

Add `audit` to `.PHONY`.

- [ ] **Step 3: GREEN**

`make audit` exits 0 and prints `found 0 vulnerabilities` twice. `make help` lists `audit`.
`make -n verify | grep -c 'npm audit'` prints `0`.

- [ ] **Step 4: Prove each line can fail**

Each recipe line must turn a finding into a non-zero exit. In each project in turn, add a known
vulnerable dev dependency to the lockfile only, without touching the committed files:
run inside the container on a throwaway copy, e.g.

```shell
docker compose run --rm --no-deps web sh -c 'cp -r /src/web /tmp/w && cd /tmp/w && npm install --package-lock-only --no-audit --no-fund lodash@4.17.20 >/dev/null && npm audit; echo exit=$?'
```

and the same with the `playwright` service and `/e2e`. Expected: findings listed and a non-zero
`exit=`. This shows `npm audit`'s exit code is what `make` sees; the committed tree stays clean
(`git status` shows only the Makefile).

- [ ] **Step 5: Gates**

`make verify` green; quote the tail. `make test-e2e` is not needed: the e2e path list triggers on
`Makefile`, but no rig file changes — run it anyway, since CI will.

- [ ] **Step 6: Commit**

```shell
git add Makefile
git commit -m "build: make audit runs npm audit in web/ and the e2e rig (#22)"
```
