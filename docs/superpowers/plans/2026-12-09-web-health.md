# #72 — `web` reports healthy only once the watch's first pass is on disk

**Date:** 2026-12-09
**Supersedes:** nothing
**Superseded by:** nothing

Ticket: https://github.com/dgerrese/ThatApp/issues/72. Stacked on #68 (PR #92), which rewrites the
same Tailwind lines in `web/build.mjs`. One task.

## Task 1: the watch writes the health marker itself

**Files:**
- new `web/tools/ready-marker.mjs` (+ `.d.mts`, like the other tools) and its test
  `web/src/ready-marker.test.ts`, following `serial-debounce.mjs` / `serial-debounce.test.ts`;
- `web/build.mjs` (watch branch only);
- `docker-compose.yml` (`web` service `command` and its comment).

**Behaviour:**

1. `build.mjs --watch` takes the marker path as an argument, `--ready-file <path>`. In watch mode
   with that argument, it removes the file at start (`rmSync(path, { force: true })`) before the
   first pass. A marker left from an earlier start of the same container cannot report healthy.
2. The worker queue's run becomes "build the worker, then mark ready once". The marker is written
   after a worker build completes **and** `dist/app.js`, `dist/app.css` and `dist/sw.js` all exist.
   It is written at most once per process. Later rebuilds never touch it. A worker build that throws
   does not write it. (The Tailwind watcher's own first write of `app.css` can trigger a worker
   build before esbuild has written `app.js`; the existence check is what stops that build from
   marking ready early.)
3. `ready-marker.mjs` exports one small function holding rule 2 (the once-only, all-three-exist
   decision and the write), so a node test can cover it against a temp directory. Name it so a
   reader can predict what it does.
4. `docker-compose.yml`: `command: sh -c 'npm ci && npm run watch -- --ready-file /tmp/web-built'`.
   The healthcheck is unchanged. Rewrite the comment above `command` to say who writes the marker
   and when.

**TDD:** RED on the assertion first for each rule in 2 (not written while a file is missing; written
once all three exist; not written a second time — e.g. delete it and call again; a throwing build
does not write it if that lives in the function). Then mutate each guard by hand, show red, restore.

**Evidence the report must show, beyond the unit tests:**

- `make up`: `web` turns healthy, and at that moment `dist/app.js`, `dist/app.css` and `dist/sw.js`
  exist. Show the web log order: worker build, then the marker. Read `THAT_PORT` from `.env`;
  `curl` `/app.js`, `/app.css` and `/sw.js` → 200.
- Restart only `web` (`docker compose restart web`): the marker from the first start is removed
  before the first pass. Show it gone early (e.g. `docker compose exec web ls /tmp/web-built`
  failing shortly after restart) and back after.
- `make test-e2e` and `make verify` pass. `make lint` passes.
- `make down` drops the `node_modules` volume; restore it with
  `docker compose run --rm --no-deps web npm ci` afterwards.

Commit: `build(web): the watch reports healthy only after its first pass is on disk (#72)`.
