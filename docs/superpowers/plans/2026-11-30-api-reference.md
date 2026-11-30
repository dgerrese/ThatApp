# The /api/* surface has a reference — Implementation Plan

**Date:** 2026-11-30
**Supersedes:** nothing
**Superseded by:** nothing

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `docs/openapi.json` describes every `/api/*` route and error code, and a Go test fails when
the spec and the server drift apart.

**Architecture:** The 23 method-and-path routes move into a package-level table in `server.go` that
both `New` and the drift test read. `instanceErrorFor`'s error-to-code pairs move into a table the
same way, so a new instance code fails the test until the spec names it. The spec is hand-written
JSON, read in the test with `encoding/json`.

**Tech Stack:** Go standard library, OpenAPI 3.1 (JSON).

**Spec:** GitHub issue #8 (`gh issue view 8`). Design of record:
`docs/superpowers/specs/2026-08-04-thatapp-design.md`, section "API surface".

## Global Constraints

- No new dependency. `encoding/json` reads the spec. A validator may run once, in a container,
  through `npx -y` — never added to any `package.json` or `go.mod`.
- No Go, Node or npm on the host: `make` or `docker compose` only.
- The registered routes do not change: same patterns, same handlers, same order of the three
  method-less patterns (`/api/`, `/mcp`, `/`) after the table.
- Every response shape in the spec comes from the Go DTOs: JSON tag names, `omitempty`, nullability
  (a pointer field or a nil slice is `null`-able unless the handler guarantees otherwise), the
  status each handler writes, and the codes each handler can return. Read the handler; do not
  infer from names.
- `/mcp` gets one short description and a pointer to `internal/server/mcp_tools.go`. Its JSON-RPC
  codes are not in the REST code list.
- Comments: few, per `CLAUDE.md`.
- Commit signed; if signing fails, unsigned (`git -c commit.gpgsign=false commit …`). Never push.

## Decisions taken in this plan (the owner may reverse them)

- **Code metadata lives in one schema.** `components.schemas.ErrorCode` is
  `{"type": "string", "enum": [...], "x-codes": {"<code>": {"status": [<int>...], "embedded": <bool>, "meaning": "<text>"}}}`.
  `status` lists every HTTP status the code is sent with as a top-level error (empty for a code that
  only ever appears embedded). `embedded: true` marks a code that also appears inside a 200 body,
  per instance or per entry. The `x-codes` keys equal the `enum`.
- **Two error shapes**, as two schemas: `Error` (`{code, message}`, the body of every non-2xx
  response) and the same `Error` object embedded in 200 bodies. `GET /api/issues` is the
  partial-failure example, with a response `example` showing one instance failed.
- **`instanceErrorFor` reads a table.** Not named by the ticket; it is what lets the test catch a
  new instance code, which the ticket asks for.
- **`docs/openapi.json` counts as code in CI.** Otherwise a spec-only pull request skips the drift
  test (`scripts/changed-files.sh` treats `docs/**` as documentation). Side effect: a spec-only
  merge publishes a pre-release image.

## Review Focus

1. A route added to the table but not the spec, or to the spec but not the table: the test names it.
2. A new `case` in the instance error table with a new code and no spec change: the test names it.
3. A code in `x-codes` but not in `enum`, or the reverse: the test names it.
4. A pull request that changes only `docs/openapi.json` runs the Go tests in CI.
5. Response shapes that drift from the DTOs: `omitempty` fields marked required, pointer fields
   not nullable, a 201 written as 200.

---

### Task 1: Routes and instance errors come from tables

**Files:**
- Modify: `internal/server/server.go:57-84`
- Modify: `internal/server/instances.go:326-352` (`instanceErrorFor`)

**Interfaces:**
- Produces: `var apiRoutes = []apiRoute{...}` with `type apiRoute struct { pattern string; handle func(*Server, http.ResponseWriter, *http.Request) }`, filled with method expressions such as `(*Server).handleHealth`. `pattern` is exactly today's string, e.g. `"PATCH /api/instances/{id}"`. 23 rows, in today's order.
- Produces: `var instanceErrors = []instanceErrorCase{...}` with `type instanceErrorCase struct { target error; status int; code, message string }`, in today's `switch` order. `instanceErrorFor` ranges over it with `errors.Is`, falls back to `500 "unexpected"`, and appends the wait phrase only on the `rate_limited` row (its `message` is the prefix `"Jira is rate-limiting requests; try again "`).

No RED for this task: it is a refactor, and the proof is that existing tests stay green unchanged.

- [ ] **Step 1:** Note the current route list: `grep -n 'HandleFunc' internal/server/server.go`. Keep it in the report.
- [ ] **Step 2:** Introduce `apiRoutes`; `New` registers each with `s.mux.HandleFunc(rt.pattern, func(w http.ResponseWriter, r *http.Request) { rt.handle(s, w, r) })` (capture `rt` per iteration — Go ≥1.22 loop semantics; check `go.mod`). The three method-less patterns stay as explicit lines after the loop.
- [ ] **Step 3:** Introduce `instanceErrors` and rewrite `instanceErrorFor` over it. The logging block after the switch is unchanged.
- [ ] **Step 4:** `make test-go` green with no test file changed. Quote the tail.
- [ ] **Step 5:** Commit: `refactor(server): routes and instance errors come from tables (#8)`.

### Task 2: The drift test, and a spec skeleton that satisfies it

**Files:**
- Create: `internal/server/openapi_test.go`
- Create: `docs/openapi.json`

**Interfaces:**
- Consumes: `apiRoutes`, `instanceErrors` from Task 1.
- Produces: `docs/openapi.json` with `openapi: "3.1.0"`, `info`, `paths` (one operation per table
  row, each with only `operationId`, `summary` and a placeholder `responses` entry), `/mcp` (one
  `post` operation, described per the Global Constraints), and `components.schemas.ErrorCode` and
  `Error` complete. Tasks 3 and 4 fill the operations.

The test reads `../../docs/openapi.json` (path relative to the package directory) into a small
struct: `Paths map[string]map[string]json.RawMessage` and the `ErrorCode` schema's `enum` and
`x-codes`. Keys of a path item that are not HTTP methods (`parameters`, `summary`, `description`)
are skipped.

- [ ] **Step 1: Write `TestOpenAPIDescribesEveryRoute`, `TestOpenAPIDescribesNoUnregisteredRoute`,
  `TestOpenAPINamesEveryInstanceErrorCode`, `TestOpenAPIErrorCodeMetadataMatchesEnum`.** Table-driven
  where it fits. Each failure message names the route (`"PATCH /api/entries/{id}"`) or the code.
  `/mcp` is the one spec path exempt from the table comparison; name it as a constant with a
  one-line reason. Every `instanceErrors` code plus `"unexpected"` must be in `x-codes` with
  `embedded: true`.
- [ ] **Step 2: RED.** With no `docs/openapi.json`, run
  `docker compose run --rm --no-deps app go test ./internal/server/ -run TestOpenAPI -v`. Expected:
  failure that says the file is missing. That is a fixture RED, not an assertion RED; it is followed
  by Step 4's assertion REDs.
- [ ] **Step 3: Write the skeleton.** Paths from Task 1's table. `ErrorCode`: every code the server
  can return — the top-level `writeError` literals in `internal/server/*.go`, `instanceErrors`,
  `"unexpected"`, and every code built into a 200 body (`pins.go:104`, `push.go:100`, `push.go:200`,
  `push.go:239`, and any other `errorBody{` or `instanceErrorBody(` site). For each: statuses, embedded
  or not, meaning. Cross-check against the codes `web/src` branches on (`grep -rn "code ===\|code ==" web/src`)
  and report any code the frontend names that the server never sends.
- [ ] **Step 4: Mutation, five times, each restored.** (a) delete one path from the spec; (b) add
  `"GET /api/bogus"` to the spec; (c) remove `rate_limited` from `x-codes` and `enum`; (d) add a row
  `{errors.New("x"), 418, "teapot", "…"}` to `instanceErrors`; (e) add a code to `enum` only. Each run
  goes red on the assertion and names the route or code. Quote all five.
- [ ] **Step 5:** `make test-go` green. Commit: `test(server): docs/openapi.json is checked against the routes and codes (#8)`.

### Task 3: The spec describes instances, issues, search and pins

**Files:**
- Modify: `docs/openapi.json` (the operations for `/api/instances*`, `/api/issues`,
  `/api/issues/search`, `/api/pins*`)
- Read: `internal/server/instances.go`, `issues.go`, `issue_search.go`, `pins.go`, `fanout.go`,
  `clients.go`, `json.go`

For every operation: path parameters, query parameters, request body schema (from the DTO the
handler decodes into, with which fields it requires), success status and body schema, and the error
codes it can return as top-level errors (from the handler and the helpers it calls). Shared shapes
go under `components.schemas`, named after the Go DTO they mirror.

`GET /api/issues` carries the partial-failure description and an `example` with one instance
failed (`error: {code: "instance_unreachable", …}`) and one succeeded. `GET /api/issues/search` and
`GET /api/pins` embed errors too: describe them the same way, from their handlers.

- [ ] **Step 1:** Write the operations.
- [ ] **Step 2:** `make test-go` green (the drift test still passes). There is no RED for prose; do not invent one.
- [ ] **Step 3:** Report a table: operation → handler function → DTOs read → codes listed. A
  reviewer will check each row against the code.
- [ ] **Step 4:** Commit: `docs(api): instances, issues, search and pins in openapi.json (#8)`.

### Task 4: The spec describes entries, timer, push, week, fetch, health and version

**Files:**
- Modify: `docs/openapi.json` (the remaining operations)
- Read: `internal/server/entries.go`, `timer.go`, `push.go`, `week.go`, `fetch.go`, `version.go`,
  `server.go` (`handleHealth`), `json.go`

Same rules as Task 3. `POST /api/push` and `POST /api/week/fetch` embed per-entry and per-instance
errors in a 200 body: describe them as Task 3 described `GET /api/issues`, from the handlers.
`GET /api/version`'s `error` is a plain string, not an `Error` object — describe it as it is.

- [ ] **Step 1:** Write the operations.
- [ ] **Step 2:** `make test-go` green.
- [ ] **Step 3:** Validate once:
  `docker compose run --rm --no-deps web sh -c 'cd /src && npx -y @redocly/cli@2 lint docs/openapi.json'`.
  Fix every error. Quote the final output. Nothing re-checks validity later; the PR says so.
- [ ] **Step 4:** Report the same table as Task 3.
- [ ] **Step 5:** Commit: `docs(api): entries, timer, push, week and the rest in openapi.json (#8)`.

### Task 5: CI checks a spec-only change, and the design points at the spec

**Files:**
- Modify: `scripts/changed-files.sh`, `scripts/changed-files_test.sh`
- Modify: `docs/superpowers/specs/2026-08-04-thatapp-design.md` ("API surface")

- [ ] **Step 1: RED.** Add to `changed-files_test.sh`:
  `check "the API spec" "docs/openapi.json\n" "code=true\ne2e=false"` (in the file's own multi-line
  style). `make test-scripts` fails on it; quote the line.
- [ ] **Step 2:** In `changed-files.sh`, `docs/openapi.json` sets `code`. Keep the other docs rules.
- [ ] **Step 3: GREEN.** `make test-scripts` passes. Mutation: revert Step 2 alone, see red, restore.
- [ ] **Step 4:** In the design's "API surface", one sentence above the block: `docs/openapi.json` is
  the living reference for routes, shapes and error codes; this list is the original design. Add
  the routes the list lacks (it has no `GET /api/health`, `GET /api/version` or
  `POST /api/week/fetch`), one line each, without shapes.
- [ ] **Step 5:** `make verify` green; quote the tail. No frontend or rig file changes, so `make test-e2e` is not required.
- [ ] **Step 6:** Commit: `build(ci): a change to docs/openapi.json runs the checks; the design points at it (#8)`.
