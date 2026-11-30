# The e2e rig's explanations match the rig — Implementation Plan

**Date:** 2026-11-30
**Supersedes:** nothing
**Superseded by:** nothing

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every comment and README line about how the e2e rig reaches the app is true of the rig as it
runs today, locally and in CI.

**Architecture:** Comments and Markdown only. No behaviour change; the `that-app` alias stays.

**Tech Stack:** Docker Compose YAML comments, a TypeScript comment, Markdown.

**Spec:** GitHub issue #23 (`gh issue view 23`) and its 2026-11-30 comment, which records two facts
that changed on the move to GitHub.

## The facts, as of `main` on 2026-11-30

- `make test-e2e` runs the rig in the `playwright` Compose service with
  `THAT_BASE_URL=http://that-e2e:8080` (`docker-compose.yml`, the `playwright` service).
- `that-e2e` is a network alias of the `app-e2e` service. It is the **upstream** that `forward.mjs`
  dials inside Compose.
- The **browsers load `http://localhost:8080`**: `playwright.config.ts` starts `forward.mjs` as a
  `webServer` and points `baseURL` at it, because a service worker and `window.caches` need a secure
  context.
- **CI runs the same way.** `.github/workflows/ci.yml`'s `e2e` job runs `make test-e2e`, so CI uses
  Compose, `that-e2e` and the forwarder too. "Behaves identically here and in CI" is true and stays.
- The forwarder skips itself only when `THAT_BASE_URL` names a localhost upstream. No workflow sets
  that today; it is a way to run the rig against an app that already listens on localhost.
- `that-app` is an alias on the `app` service that nothing uses (filed as #81). Its comment says the
  rig targets it; that is false.
- The bare name `app` is avoided because `.app` is a real gTLD on Chromium's and Firefox's HSTS
  preload list. `that-e2e` follows the same `that-*` naming, although `app-e2e` itself does not
  collide. Both reasons stay, briefly.

## Global Constraints

- Comments and Markdown only. `git diff` touches no code token, no YAML key or value, no TypeScript
  statement. The `that-app` alias stays.
- Do not restructure the README; edit the paragraphs that are wrong.
- Comments: few and short, per `CLAUDE.md`.
- Commit signed; if signing fails, unsigned. Never push.

## Review Focus

1. A sentence that is still false after the edit (check each against the facts above and the files).
2. A sentence made false by the edit, in particular anything about CI.
3. A non-comment change in `docker-compose.yml` or `playwright.config.ts`.

---

### Task 1: The rig's explanations are true

**Files:**
- Modify: `docker-compose.yml` (the comment on the `app` service's `that-app` alias, and the comment
  on the `app-e2e` service's `that-e2e` alias)
- Modify: `.claude/e2e/playwright.config.ts` (the header comment, lines 3-11)
- Modify: `.claude/e2e/README.md` ("Why the base URL says `that-e2e`, not `app-e2e`", and the last
  paragraph of "Why the browsers load localhost")
- Check: `.github/workflows/ci.yml` comments about the rig

No RED: there is no executable behaviour. The check is the diff and the gates.

- [ ] **Step 1:** `docker-compose.yml`: the `that-app` comment keeps the gTLD reason and says the
  alias is no longer used by the rig (which targets `that-e2e` on `app-e2e`). The `that-e2e` comment
  says it is the upstream `forward.mjs` dials, and drops "kept for symmetry with that-app".
- [ ] **Step 2:** `playwright.config.ts` header: the rig runs inside Compose, here and in CI (both
  through `make test-e2e`); `that-e2e` is the upstream; the browsers load `localhost` through
  `forward.mjs` (the next comment explains why). Keep the gTLD reason in one sentence. It must not
  imply that the browsers load a `that-*` host.
- [ ] **Step 3:** README: tell the upstream (`that-e2e`) apart from the browser's origin
  (`http://localhost:8080`); drop "every host name this rig touches is `that-*`"; replace "which is
  how CI runs it (… no Compose network)" with the true condition (only when `THAT_BASE_URL` names a
  localhost upstream; CI does not, it runs `make test-e2e`).
- [ ] **Step 4:** Read `.github/workflows/ci.yml`'s comments on the rig and fix any that are false.
  Report what you checked even if nothing changes.
- [ ] **Step 5:** `git diff -U0 | grep '^[+-]' | grep -v '^[+-][+-]'` — every changed line is a
  comment or Markdown. Quote the check.
- [ ] **Step 6:** `make verify` and `make test-e2e` green; quote the tails.
- [ ] **Step 7:** Commit: `docs(e2e): the rig's explanations match how it reaches the app (#23)`.
