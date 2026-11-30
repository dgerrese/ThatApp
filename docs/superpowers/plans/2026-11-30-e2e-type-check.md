# The e2e specs are type-checked — Implementation Plan

**Date:** 2026-11-30
**Supersedes:** nothing
**Superseded by:** nothing

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `make tsc` and CI type-check the Playwright specs and `playwright.config.ts` in `.claude/e2e`.

**Architecture:** The rig gets its own `tsconfig.json` and its own `typescript`. `make tsc` runs
`tsc` inside the `playwright` Compose service, the same way `make test-e2e` runs Playwright there.
The CI `tsc` job loads the cached Playwright image, as the `e2e` job does.

**Tech Stack:** TypeScript 5, `@playwright/test` 1.63.0, Docker Compose, GitHub Actions.

**Spec:** GitHub issue #21 (`gh issue view 21`). Its body names `.forgejo/workflows/verify.yml` and
`e2e.yml`; on GitHub these are the `tsc` job in `.github/workflows/ci.yml` and the e2e path list in
`scripts/changed-files.sh`.

## Global Constraints

- No Go, Node or npm on the host. Everything runs through `make` or `docker compose`.
- `.claude/e2e/tsconfig.json` has `strict: true`, `noUncheckedIndexedAccess: true`, `noEmit: true`.
  Do not copy web's other flags (`noUnusedLocals` and the rest) — the ticket names only these.
- No `any`, `as any`, or non-null assertion (`!`) to get past a type error.
- Do not change what a spec tests (out of scope in #21). A fix that changes emitted JavaScript is a
  finding to report, not something to slip into the diff.
- No linting of the specs (out of scope).
- New dev dependencies in `.claude/e2e/package.json`: `typescript` (named by the ticket) and
  `@types/node` (not named; nine errors are `process` without Node types — record it as a decision
  the owner may reverse).
- Commit unsigned (`git -c commit.gpgsign=false commit …`) if signing fails. Never push.

## Review Focus

1. A machine whose `playwright-node-modules` volume predates this change: `make tsc` must still
   find `typescript`, so the target runs `npm ci` first (as `make test-e2e` does). Bare `npx tsc`
   would fetch the unrelated `tsc` package from npm.
2. `make tsc` must not start the app stack: `--no-deps` on the `run`.
3. CI's `tsc` job must not rebuild the Playwright image with browsers on every run: it restores
   `.ci-cache/playwright.tar` and `docker load`s it, and runs with no `--build`.
4. Lockfile written by root inside the container: `.claude/e2e/package.json` and
   `package-lock.json` must stay owned by the host user (uid 1001). Check with `ls -ln`.
5. A type error in `playwright.config.ts` (not only in `tests/`) must fail `make tsc`.

---

### Task 1: The rig has a strict tsconfig, and its specs type-check clean

**Files:**
- Create: `.claude/e2e/tsconfig.json`
- Modify: `.claude/e2e/package.json`, `.claude/e2e/package-lock.json`
- Modify (fixes): `tests/cut-text.spec.ts:245`, `tests/entries.spec.ts:223`,
  `tests/failed-refresh.spec.ts:182`, `tests/scrim.spec.ts:109`, `tests/search.spec.ts:656`,
  `tests/tooltip.spec.ts:351`, `tests/week.spec.ts:1511-1512` (all under `.claude/e2e/`)

**Interfaces:**
- Produces: `.claude/e2e/tsconfig.json`, checked by `npx tsc` (no `-p`) from `/e2e` in the
  `playwright` service. Task 2 relies on that exact invocation.

- [ ] **Step 1: Add the config and the two dev dependencies**

`tsconfig.json`: `target` ES2022, `module` ESNext, `moduleResolution` bundler, `lib`
`["ES2022", "DOM", "DOM.Iterable"]`, `strict`, `noUncheckedIndexedAccess`, `noEmit`, `skipLibCheck`,
`types: ["node"]`; `include: ["tests/**/*.ts", "playwright.config.ts"]`.

Install with the container's npm so the lockfile matches the image:

```shell
docker compose --profile e2e run --rm --no-deps playwright sh -c 'npm install --save-dev --no-audit --no-fund typescript@^5 @types/node'
```

Pin `typescript` to the same major as `web/package.json` (`^5`). Then `ls -ln .claude/e2e/package*.json`;
fix ownership to 1001:1001 if root wrote them (through a container, e.g. `docker compose run --rm --no-deps --user 0 playwright chown 1001:1001 package.json package-lock.json`).

- [ ] **Step 2: Run the check and see RED**

```shell
docker compose --profile e2e run --rm --no-deps playwright sh -c 'npm ci --no-audit --no-fund && npx tsc'
```

Expected: exit 2 with exactly nine errors — the `process` errors are gone. A probe on 2026-11-30 saw:
`cut-text.spec.ts(245)` TS2322 `Promise<Disposable>`; `entries.spec.ts(223)` and `scrim.spec.ts(109)`
TS2345 `{ ticket: unknown }`; `failed-refresh.spec.ts(182)` TS2322 `Promise<boolean>`;
`search.spec.ts(656)` TS2532; `tooltip.spec.ts(351)` TS2345 `Record<string, string>`;
`week.spec.ts(1511-1512)` TS2339 on `never`. Quote the output in the report. Any other error list
is a finding to report before fixing.

- [ ] **Step 3: Fix each error at its cause**

For each of the nine, the report states: the cause, the fix, and **whether the emitted JavaScript
changes**. A type-only fix (an annotation, a generic argument, a narrowing that already held at run
time) is the expected shape. Look hardest at `{ ticket: unknown }` and the `never` in `week.spec.ts`:
either may show a spec that never asserted what its name says. If a fix has to change runtime
behaviour, stop and report it rather than committing it.

- [ ] **Step 4: Run the check and see GREEN**

Same command as Step 2. Expected: exit 0, no output from `tsc`.

- [ ] **Step 5: Run the specs you touched**

```shell
make test-e2e E2E_ARGS="cut-text.spec.ts entries.spec.ts failed-refresh.spec.ts scrim.spec.ts search.spec.ts tooltip.spec.ts week.spec.ts"
```

Expected: all pass in both browsers.

- [ ] **Step 6: Commit**

```shell
git add .claude/e2e/tsconfig.json .claude/e2e/package.json .claude/e2e/package-lock.json .claude/e2e/tests
git commit -m "build(e2e): strict tsconfig for the rig, and its specs type-check (#21)"
```

### Task 2: `make tsc` and CI run the rig's type check

**Files:**
- Modify: `Makefile` (the `tsc` target, lines 89-92)
- Modify: `.github/workflows/ci.yml` (the `tsc` job, around line 160)
- Check, likely unchanged: `scripts/changed-files.sh` (the e2e path list)

**Interfaces:**
- Consumes: Task 1's `npx tsc` from `/e2e` in the `playwright` service.

- [ ] **Step 1: Add the line to `make tsc`**

```make
	$(COMPOSE) --profile e2e run --rm --no-deps playwright sh -c 'npm ci --no-audit --no-fund && npx tsc'
```

Update the target's `##` help text to say it type-checks the e2e rig too.

- [ ] **Step 2: Prove the target fails on a planted error — twice**

Plant `const planted: number = "x";` in one spec, run `make tsc`, show a non-zero exit and the
TS2322 line. Remove it. Plant the same line in `playwright.config.ts`, repeat, remove. Quote both
outputs in the report; the PR shows them too (#21's criterion). Then `make tsc` exits 0.

- [ ] **Step 3: Give the CI `tsc` job the Playwright image**

`needs` keeps `web-deps`. Add the same restore + `docker load` steps the `e2e` job uses (keyed on
`needs.web-deps.outputs.playwright-image`), and run `make tsc` unchanged — `make tsc` has no
`--build`, so the loaded image is used; on a cache miss Compose builds it.

- [ ] **Step 4: Check the e2e path list**

`scripts/changed-files.sh` must match `.claude/e2e/tsconfig.json`, `Makefile` and
`.github/workflows/ci.yml`. Show it with:

```shell
printf '.claude/e2e/tsconfig.json\n' | sh scripts/changed-files.sh
```

Expected: `e2e=true`. Edit the list only if it does not match. `make test-scripts` must pass.

- [ ] **Step 5: Run the gates**

`make verify` then `make test-e2e`. Both green; quote the tail of each.

- [ ] **Step 6: Commit**

```shell
git add Makefile .github/workflows/ci.yml
git commit -m "build: make tsc and CI type-check the e2e rig (#21)"
```
