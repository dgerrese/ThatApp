# #14 — A ticket's details open in a modal: Implementation Plan

**Date:** 2026-12-09
**Supersedes:** nothing
**Superseded by:** nothing

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A plain click on any ticket key opens a modal with the ticket's status, reporter, priority, estimate and description, read live from Jira. The modal has two layouts, and the browser remembers which one was last used.

**Architecture:**
- **Server.** The Jira client gains `IssueDetails` (summary, status, time tracking, reporter, priority and the rendered description) and `Image` (one authenticated fetch with guards).
- **Two new routes.** `GET /api/issues/{id}/{key}` returns the details and writes the estimate figures into `issue_cache` through `cacheIssues`. `GET /api/instances/{id}/image?src=` proxies a description image, and only from the instance's own site or its own gateway prefix.
- **Browser.** The description is sanitised with the Sanitizer API (`Element.setHTML`) inside an inert document. One walk then rewrites images to the proxy and fixes links, and the result is adopted into the modal.
- **The modal.** `that-ticket-details` is a light-DOM `<dialog>` opened with `showModal()` and loaded by dynamic `import()`. One delegated listener in `main.ts` opens it from every key marked with `data-details-*`. A Ctrl, Meta, Shift or middle click is left alone, so the key's link still opens Jira.

**Tech Stack:** Go standard library + `modernc.org/sqlite`, vanilla TypeScript, Tailwind v4, `node --test` with happy-dom, Playwright (Firefox and Chromium).

**Spec:** GitHub issue #14 (`gh issue view 14`). Where the body and the comments differ, the body wins: it says **reporter**, not assignee. The drawing of record is `/home/dion/Projects/personal/ThatApp/.superpowers/brainstorm/48100-1793790116/content/ticket-details-modal-v6.html`. It is git-ignored, on the owner's machine, and read-only. Its "A: one column" / "B: details beside" buttons and the in-modal toggle both work. Its `<style>` block at lines 15–74 holds every `m-*` rule this plan cites. Background: `docs/superpowers/specs/2026-08-04-thatapp-design.md`, `…/2026-08-20-visual-design-language.md`, `…/2026-09-03-today-and-week-design.md`, the prototype `docs/superpowers/prototypes/2026-09-03-app-prototype.html`, and #27's plan `docs/superpowers/plans/2026-12-08-estimate.md`. This branch is stacked on #27.

## OPEN QUESTIONS

1. **The image URL shapes in Jira's rendered description are unconfirmed, and the scoped token may not be allowed to read attachments at all; the plan builds for the known attachment paths and the owner checks one real screenshot before the merge.**
   - **What is confirmed.** Atlassian's REST v3 reference (Context7, swagger-v3) says that `GET /rest/api/3/attachment/{content|thumbnail}/{id}` answers **303** to a download URL on another host unless `redirect=false` is sent, and then answers 200. So a proxy that follows "no redirect to another host" must re-base every attachment onto the gateway with `redirect=false`. Otherwise it refuses every real attachment while its tests pass.
   - **What is not confirmed.** No source settled what `<img src>` looks like in `renderedFields.description` on Jira Cloud.
   - **What this plan builds.** It recognises `/secure/attachment/{id}/…`, `/secure/thumbnail/{id}/…` and `/rest/api/{2|3}/attachment/{content|thumbnail}/{id}`, on the site host, on the gateway prefix, or relative. It re-bases them to `{APIBaseURL}/rest/api/3/attachment/{content|thumbnail}/{id}?redirect=false`, with credentials. Any other image on the site host (emoticons, `/images/icons/…`) is fetched from the site host **without** credentials, because the site host rejects basic auth.
   - **Scope.** The owner's token is scoped (the 2026-09-01 note: reads work, worklog writes 401 "scope does not match"). If it lacks `read:attachment:jira`, every attachment answers 401 or 403, and the modal shows the image's alt text.
   - **What to do.** The owner checks one real ticket that has a screenshot, on the dev stack, before the merge (Task 12, Step 4). If the shape differs, the pattern in Task 4 changes. If the scope is missing, the token needs reminting. Nothing else changes.
2. **There is no fake Jira in the e2e rig, so the image criterion is split: a browser e2e with stubbed `/api/*` routes, plus the Go `httptest` table for the endpoint.** The criterion "an image in a description renders inline … (e2e against the fake Jira)" assumes a fake Jira exists. `app-e2e` starts with an empty database, and the specs read for this plan (`estimate.spec.ts`, `settings.spec.ts`) stub `/api/*` with `page.route`. This plan does not build a fake Jira service, which would mean a new Compose service and a `scripts/changed-files.sh` entry. It splits the criterion instead:
   - The browser e2e stubs `/api/issues/1/{key}` and `/api/instances/1/image`. It proves that the image renders inline through the endpoint and that the original Jira URL is never requested.
   - Task 4's table-driven Go test proves the endpoint itself against `httptest` servers.
   - If the owner wants the full path in one e2e, that is a separate rig ticket.

## Forced difference for the owner (goes in the PR body)

- **The image criterion is proven in two halves, not one e2e.** The criterion "an image in a description renders inline in the modal through the endpoint (e2e against the fake Jira)" assumes a fake Jira the rig does not have (OPEN QUESTION 2). The build proves it with a browser e2e that stubs `/api/issues/1/{key}` and `/api/instances/1/image` (Task 9b), plus the Go `httptest` table for the endpoint itself (Task 4). The PR body says so, and the box is ticked only with that note beside it, never silently.

## Builder's calls (the most conservative reading; the owner can reverse any)

- **The image route** is `GET /api/instances/{id}/image?src=<the raw src attribute>`. It is instance-scoped, beside `POST /api/instances/{id}/test`. The server resolves `src` itself, so resolution happens in one place.
- **Credentials go to the API base only.** `jira.Client.Image` sets basic auth only when the target's origin is the client's own base origin.
- **The gateway guard is a prefix, not a host.** `api.atlassian.com` serves every tenant, so a gateway URL is allowed only when it starts with `{APIBaseURL}/`. Any path with a `..` segment, and any URL with userinfo, is refused.
- **Proxy limits:**
  - Allowed types are `image/png`, `image/jpeg`, `image/gif` and `image/webp`. **SVG is refused**, because served from the app's origin it could carry script.
  - The cap is 10 MiB, read through `io.LimitReader(n+1)`.
  - **Every redirect is refused.** A same-host redirect would carry basic auth across tenants on `api.atlassian.com` (`/ex/jira/c1` → `/ex/jira/c2`). Attachments are fetched with `redirect=false`, so Jira has no reason to redirect.
  - The response carries `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'` and `Cache-Control: no-store` ("Nothing is stored").
- **The sanitiser config is a remove list, not an allow list:** `setHTML(html, { sanitizer: { removeElements: ["style","template","form","input","button","select","option","textarea","dialog","object","embed","iframe","frame","frameset","video","audio","source","link","meta","base","svg","math"], attributes: ["href","src","alt","title","colspan","rowspan"] } })`.
  - An `elements` allow list would remove every unlisted element **with its children**, which loses real Jira text: `<font color>` from `{color}`, `<time>`, `<details>`/`<summary>`, `<center>`, `<figure>`, `<label>`. A remove list keeps unknown elements and their text.
  - MDN's `SanitizerConfig` page confirms the shape: "Either the `elements` or `removeElements` array may be defined, but not both" (a `TypeError` otherwise), and a global `attributes` array may stand beside `removeElements`.
  - `setHTML` always removes unsafe content as well (`<script>`, `on*` handlers, `javascript:` URLs), whatever the config.
  - Without `Element.prototype.setHTML`, for example on Firefox ESR 140, the description renders as plain text, from the `textContent` of `DOMParser` output.
- **Links in the description.** `http:`, `https:` and `mailto:` links stay, with `target="_blank" rel="noopener"`. A relative link resolves against `siteUrl`. A link that cannot be resolved, or uses another scheme, is replaced by its text. An `<img>` without a `src` is removed.
- **Keys that are not links** keep their look and gain `role="button"`, `tabindex="0"`, and Enter and Space to open the modal. This covers the entry dialog, the stop dialog, the rail, and the Today, Week and search keys of an instance with no site URL. All of them open the modal.
- **The tooltip on link keys** changes from "open in Jira" to **"show details"**. Keys that are not links gain no tooltip. The rail key keeps its cut-text tooltip.
- **Empty values.** An empty description reads "No description.". A missing reporter or priority reads "—".
- **While loading**, the header shows the instance, the key and the caller's summary (none from the rail). There is no "Open in Jira" link until the details land, and no layout toggle. The body reads "Loading…".
- **On failure**, the body shows `that-alert` (error) with "Could not read {KEY}: {server message}" (`messageOf`), then a secondary `that-button` "Retry".
- **Avatar.** The hue is FNV-1a 32-bit over the account id's UTF-16 code units, `% 12 * 30`. The initials are the first letter of the first word and of the last word, upper-cased; one word gives one letter, and an empty name gives "?". Letters are taken with `Array.from`, so a surrogate pair stays whole. A reporter with no account id gets no avatar, only the name.
- **The layout choice** is `localStorage["ticket-details-layout"]`, either `"above"` (A, the default) or `"beside"` (B). It is read and written like `theme.ts`: storage that throws means the default.
- **The opener.** Closing focuses the opener if it is still connected. A Today repaint can replace the key, and then focus stays where the browser puts it.
- **The prototype** gains the modal without the Comments section, which belongs to #34.
- **"Refreshes its estimate everywhere" means the cache.** The rows behind the modal show the new figures on their next read; the modal does not announce a change to make them re-read.
- **The details column keeps the drawing's `overflow-y: auto`.** It never overflows at 260px with four fields, so it does not scroll in practice, as the ticket asks.
- **A click on a search hit's key closes the search panel**, through its existing `focusout` rule, as the modal takes focus. Closing the modal then finds the key disconnected, and focus stays where the browser puts it.

## Global Constraints

- Docker only: there is no Go, Node or npm on the host. The worktree is `/home/dion/Projects/personal/ThatApp-autopilot`, on branch `issue-14-ticket-details`. Its `.env` sets `COMPOSE_PROJECT_NAME=thatapp-autopilot` and `THAT_PORT=8091`. Commands:
  - Go: `docker compose run --build --rm --no-deps app go test ./internal/<pkg>/ -run '<pattern>' -v`
  - web unit: `docker compose run --build --rm --no-deps web node --test src/<file>.test.ts`
  - e2e: `make test-e2e E2E_ARGS=tests/<spec>.ts`
- Vanilla TypeScript with `strict` and `noUncheckedIndexedAccess`. No `any`, no `as any`, no non-null assertion. The TypeScript in use (5.9.3) has no `setHTML` in `lib.dom.d.ts`, so Task 6 adds an ambient `web/src/sanitizer.d.ts` that declares the method **optional** on `Element`. The fallback then type-checks without a cast.
- happy-dom has no `setHTML`, so the sanitiser's safety is proven by e2e in both browsers (Task 9b). The node tests cover only the rewrite walk.
- Playwright 1.63.0 ships Chromium 153 and Firefox 155 (read from its `browsers.json` in the e2e image). MDN browser-compat-data gives `Element.setHTML`, `Document.parseHTML` and `Sanitizer` as Chrome 146 and Firefox 148.
- Tailwind v4 utilities, plus unlayered rules in `web/src/styles.css` for anything off the ruler and for the foreign description HTML (`.that-rich`). `vocabulary.test.ts` forbids `rounded-[…]` literals in `.ts`.
- Light DOM. No `*.test.ts` imports a file that defines a custom element, so each element is a thin shell over a plain paint module.
- The modal is reached only through dynamic `import()`. `main.ts` and `rail.ts` are in the entry bundle, so the delegated listener in `ticket-key.ts` must stay small and import nothing heavy.
- Go: standard library first. Wrap errors with `%w`. Write table-driven tests with `t.Run`, use `httptest` for Jira, and never contact a real Jira.
- A node test asserts on values read from an element, never on the element itself (CB#206).
- TDD with mutation: each task's report names the mutation it ran and whether it failed the test.
- RED fails on an assertion, never on a compile error (the `ticket-workflow` skill). Each Step 2 first adds the exported names with stub bodies that return zero values, so the build passes and the test fails for the reason it names. The report quotes the failing assertion.
- Names reused from #27: `that-estimate` and its `show(figures)` (no third part, so the legend lists two parts), `listEstimates()`, `estimateFor()`, `cacheIssues`, `jira.Issue`, `issueFields`, `issueFrom`, `issueFieldNames`.
- **New routes and PR #80.** PR #80 (open) adds `docs/openapi.json` and a test that every registered route is documented. Whichever of #80 and this branch merges second adds `GET /api/issues/{id}/{key}` and `GET /api/instances/{id}/image` to `docs/openapi.json`. Say so in the PR body.
- Copy, exactly:
  - Labels: "Open in Jira", "Status", "Reporter", "Priority", "Estimate", "Description"
  - Body lines: "Loading…", "No description.", "Could not read {KEY}: {message}", "Retry"
  - Toggle labels and tooltips: "show details beside" (in A), "show details above" (in B)
  - Key tooltip: "show details"
  - Dialog accessible name: "{KEY} details"
- Commits: subagents commit and never push. If signing fails, run `git -c commit.gpgsign=false commit …`.

## Review Focus

1. **Another tenant's image through the shared gateway.** `https://api.atlassian.com/ex/jira/<other-cloud>/rest/api/3/attachment/content/1` must be refused, and so must a `..` escape out of the instance's prefix. Pinned in Task 4 (`imageTarget` rows "other cloud id" and "dot-dot escape").
2. **The original Jira image URL fetched straight from the browser**, before the rewrite or by a `srcset`, which would leak the request and show a broken image. Pinned in Task 9b (e2e: a `context.route` on the site host records nothing).
3. **A stale answer painting into a newer modal.** Close during the fetch, open another ticket, then release the first response: the new modal shows only its own ticket. Pinned in Task 9a.
4. **Modified clicks still reach Jira.** Ctrl/Meta, Shift and middle clicks must not open the modal. Pinned in Task 7 (`isPlainClick` unit cases) and Task 10 (e2e Ctrl-click and middle-click).
5. **Escape over a stacked dialog.** It closes only the modal, the entry dialog stays open, and focus returns to the key. If a tooltip is open, the first Escape closes the tooltip. Pinned in Task 10.

---

### Task 1: The Jira client reads a ticket's details

**Files:**
- Create: `internal/jira/details.go`, `internal/jira/details_test.go`

**Interfaces:**
- Consumes: `issueFields`, `issueFrom`, `issueFieldNames` (`internal/jira/search.go`), `(*Client).do`.
- Produces:
```go
type Person struct{ AccountID, DisplayName string }
type IssueDetails struct {
	Issue                  // Key, Summary, Status, OriginalEstimateSeconds, TimeSpentSeconds
	Reporter        *Person // nil when Jira has none
	Priority        string  // "" when none
	DescriptionHTML string  // renderedFields.description; "" when null or absent
}
func (c *Client) IssueDetails(ctx context.Context, key string) (*IssueDetails, error)
```
  It sends `GET /rest/api/3/issue/{key}?fields=summary,status,timetracking,reporter,priority,description&expand=renderedFields`. The `description` field must be named, or `renderedFields.description` comes back empty.

- [ ] **Step 1: Write the failing tests.** `TestIssueDetails` is table-driven over the stand-in's status and body. Each case asserts the returned fields or the error:
  - "a full issue": the reporter is `{"accountId":"5b10ac","displayName":"Mark Jansen"}`, the priority `{"name":"High"}`, `renderedFields.description` is `"<p>Hi</p>"`, and `timetracking` holds 28800/3600. Expect all of them, plus `Issue.Key`, `Summary` and `Status`.
  - "an empty description": `renderedFields: {"description": null}` → `DescriptionHTML == ""`. Also `renderedFields` absent → `""`.
  - "no reporter and no priority": both `null` → `Reporter == nil` and `Priority == ""`.
  - "an unknown key": 404 → `errors.Is(err, ErrNotFound)`.
  - "a permission error": 403 → `errors.Is(err, ErrForbidden)`.
  - Every case asserts the request: the path is `/rest/api/3/issue/NW-812`, `fields` is exactly `summary,status,timetracking,reporter,priority,description`, and `expand` is `renderedFields`.

- [ ] **Step 2: Stub, then watch them fail.** Add the types and `IssueDetails` returning `&IssueDetails{}, nil`. Run: `docker compose run --build --rm --no-deps app go test ./internal/jira/ -run TestIssueDetails -v`. Expected: FAIL on the request assertion (the path is empty, since no request was sent), and on `Summary` for "a full issue".

- [ ] **Step 3: Implement.** Use the response struct `{ Key; Fields struct{ issueFields; Reporter *struct{AccountID, DisplayName}; Priority *struct{Name} }; RenderedFields struct{ Description *string } }`. The embedded unexported `issueFields` has its fields promoted by `encoding/json`. Build `Issue` with `issueFrom`. The field list is `append(slices.Clone(issueFieldNames), "reporter", "priority", "description")`.

- [ ] **Step 4: Run the tests and watch them pass**, then `make test-go`. Mutations:
  - Drop `"description"` from the list. The fields assertion fails.
  - Return `&Person{}` instead of nil for a null reporter. "no reporter and no priority" fails.
  - Restore after each.

- [ ] **Step 5: Commit** — `git add internal/jira/details.go internal/jira/details_test.go && git commit -m "feat(jira): read a ticket's reporter, priority and rendered description (#14)"`

---

### Task 2: The Jira client fetches one image, with guards

**Files:**
- Create: `internal/jira/image.go`, `internal/jira/image_test.go`

**Interfaces:**
- Produces:
```go
var (
	ErrNotImage         = errors.New("jira: not an allowed image type")
	ErrImageTooLarge    = errors.New("jira: image too large")
	ErrRedirectOffHost  = errors.New("jira: redirect to another host")
)
// Image GETs target. Basic auth is set only when target's origin equals the client's base origin.
func (c *Client) Image(ctx context.Context, target string, maxBytes int64) (contentType string, body []byte, err error)
```
- **The request.** It runs on a copy of `c.http` whose `CheckRedirect` always returns `ErrRedirectOffHost`: no redirect is followed, same host or not, because a same-host redirect on the shared gateway can cross tenants with the credentials attached.
- **Status mapping** uses `statusError`, so 401, 403, 404, 429 and 5xx keep their sentinels. A transport failure is `ErrUnreachable`, unless it wraps `ErrRedirectOffHost`; check that one first.
- **Content type.** It is parsed with `mime.ParseMediaType`, and the allowlist is `image/png`, `image/jpeg`, `image/gif` and `image/webp`. Anything else is `ErrNotImage`.
- **Size.** More than `maxBytes` bytes read through `io.LimitReader(body, maxBytes+1)` is `ErrImageTooLarge`. That is the one guard; there is no `Content-Length` pre-check.

- [ ] **Step 1: Write the failing tests.** `TestImage` is table-driven over `httptest` servers. Base is server A, at `A.URL + "/ex/jira/c1"`. Other is server B.

| case | target | the server does | expect |
| --- | --- | --- | --- |
| png from the base, with auth | A `/ex/jira/c1/rest/api/3/attachment/content/1?redirect=false` | asserts basic auth, 200 `image/png` | type `image/png`, body equal |
| png from another origin, no auth | B `/images/icons/emoticons/smile.png` | asserts **no** `Authorization`, 200 `image/png` | ok |
| redirect to another host | A `/r` → 302 to B `/img` | — | `ErrRedirectOffHost`, and B saw no request |
| redirect on the same host | A `/ex/jira/c1/r` → 302 to A `/ex/jira/c2/img` | — | `ErrRedirectOffHost`, and `/ex/jira/c2/img` saw no request |
| html | A | 200 `text/html` | `ErrNotImage` |
| svg | A | 200 `image/svg+xml` | `ErrNotImage` |
| too large | A | 11 bytes with `maxBytes` 10 | `ErrImageTooLarge` |
| exactly the cap | A | 10 bytes | ok |
| not found | A | 404 | `ErrNotFound` |

- [ ] **Step 2: Stub, then watch them fail.** Add the sentinels and `Image` returning `"", nil, nil`. Run: `docker compose run --build --rm --no-deps app go test ./internal/jira/ -run TestImage -v`. Expected: FAIL on the content type in the png cases (`"" != "image/png"`) and on `errors.Is(err, ErrNotImage)` in the html and svg cases.

- [ ] **Step 3: Implement** as in Interfaces. Compare origins with `scheme + "://" + host`.

- [ ] **Step 4: Run the tests and watch them pass**, then `make test-go`. Mutations, restoring after each:
  - Read through `LimitReader(maxBytes)` instead of `maxBytes+1`. "too large" fails.
  - Always set auth. "no auth" fails.
  - Return nil from `CheckRedirect`. Both redirect rows fail.

- [ ] **Step 5: Commit** — `git add internal/jira/image.go internal/jira/image_test.go && git commit -m "feat(jira): fetch one image with type, size and redirect guards (#14)"`

---

### Task 3: `GET /api/issues/{id}/{key}`

**Files:**
- Create: `internal/server/details.go`, `internal/server/details_test.go`
- Modify: `internal/server/server.go` (register before the `/api/` catch-all), `docs/superpowers/specs/2026-08-04-thatapp-design.md` (API list, after `GET /api/issues/search`)

**Interfaces:**
- Consumes: `jira.IssueDetails` (Task 1), `s.clients.forInstance`, `s.cacheIssues`, `writeInstanceError`, `idFromPath`, `browseURL`, `seedInstance` and `cachedFiguresOf` (test helpers in `issues_test.go`).
- Produces: `GET /api/issues/{id}/{key}` → `200`:
```json
{"instanceId":1,"issueKey":"NW-812","summary":"…","status":"In Progress","priority":"High",
 "reporter":{"accountId":"5b10ac","displayName":"Mark Jansen"},
 "descriptionHtml":"<p>…</p>","siteUrl":"https://x.atlassian.net","url":"https://x.atlassian.net/browse/NW-812"}
```
  - `reporter` is `null` when Jira has none.
  - `priority` and `descriptionHtml` are `""` when absent.
  - With no site URL, `siteUrl` and `url` are both `""`.
  - Errors:
    - a non-numeric id → `404 not_found`
    - an unknown instance → `404 instance_not_found`
    - Jira 404 → `404 issue_not_found` (checked **before** `writeInstanceError`, which would map it to `502 account_not_found`)
    - anything else goes through `writeInstanceError` (403 → `403 permission_denied`, 5xx → `502 instance_unreachable`)
  - A successful read calls `s.cacheIssues(r.Context(), inst.ID, []jira.Issue{details.Issue})` **before** it writes the response, so a `listEstimates()` sent after the response sees the new figures.
  - The Jira call runs under `issueFetchTimeout`, as `handleCreatePin` does.

- [ ] **Step 1: Write the failing tests.** `TestGetIssueDetails` is table-driven over the Jira stand-in. Seed with `seedInstance(t, db, sealer, "Ridgeline", site, srv.URL)`.
  - "full": assert the whole JSON body, and `cachedFiguresOf(t, db, id, "NW-812") == (28800, 3600)`. This proves the cache write.
  - "no reporter, no priority, null description": `reporter` decodes as JSON `null`, and both strings are `""`.
  - "no site URL": `url` and `siteUrl` are `""`.
  - "unknown key" → 404 `issue_not_found`. "forbidden" → 403 `permission_denied`. "Jira 500" → 502 `instance_unreachable`.
  - Outside the table: an unknown instance id → 404 `instance_not_found`, and `/api/issues/abc/NW-1` → 404 `not_found`.
  - `GET /api/issues/search?q=x` still reaches the search handler. Assert it does not answer `instance_not_found`.

- [ ] **Step 2: Stub, then watch them fail.** Register the route with a handler that writes `501`. Run: `docker compose run --build --rm --no-deps app go test ./internal/server/ -run TestGetIssueDetails -v`. Expected: FAIL on the status assertion (`501 != 200`, `501 != 404`, and so on), and `cachedFiguresOf` fails with "NW-812 is not in the issue cache".

- [ ] **Step 3: Implement.** Write the handler `handleGetIssueDetails` and the DTO, and register `s.mux.HandleFunc("GET /api/issues/{id}/{key}", s.handleGetIssueDetails)`. In the design doc, add the line `GET /api/issues/:instanceId/:key        one ticket's details, read live from Jira; refreshes its issue_cache row (#14)`.

- [ ] **Step 4: Run the tests and watch them pass**, then `make test-go`. Mutations, restoring after each:
  - Drop the `ErrNotFound` check. "unknown key" answers 502.
  - Move `cacheIssues` after `writeJSON` in a goroutine. The cache assertion fails or is flaky. Delete the call to see it fail deterministically.

- [ ] **Step 5: Commit** — `git add internal/server/details.go internal/server/details_test.go internal/server/server.go docs/superpowers/specs/2026-08-04-thatapp-design.md && git commit -m "feat(server): GET /api/issues/{id}/{key} reads a ticket's details and refreshes its estimate (#14)"`

---

### Task 4: `GET /api/instances/{id}/image`

**Files:**
- Create: `internal/server/image.go`, `internal/server/image_test.go`
- Modify: `internal/server/server.go`, `docs/superpowers/specs/2026-08-04-thatapp-design.md`

**Interfaces:**
- Consumes: `jira.Client.Image` and its sentinels (Task 2), `forInstance`.
- Produces:
  - `var errImageNotAllowed = errors.New("image not on this instance")`
  - `func imageTarget(inst store.Instance, src string) (target string, err error)`. It is pure, and runs after `forInstance` has filled `inst.APIBaseURL`. Its rules:
    1. Parse `src` into `u`. Resolve a relative `src` (including a scheme-relative `//host/…`) against `inst.SiteURL`; with an empty `SiteURL`, a relative `src` is refused. Refuse userinfo, and refuse a scheme other than http or https once resolved.
    2. Every check below reads the **parsed** URL, never the raw `src`: the scheme and `u.Host` compared case-insensitively, and the decoded `u.Path`.
    3. Refuse a `u.Path` where `path.Clean(u.Path) != u.Path`, ignoring one trailing slash. Because `u.Path` is decoded, this catches `..`, `%2e%2e` and `//`.
    4. On the site origin, an attachment path (the regexp below) is re-based to `{APIBaseURL}/rest/api/3/attachment/{content|thumbnail}/{id}?redirect=false`. Any other site path is returned as `u.String()`; it is fetched without credentials.
    5. On the gateway origin (scheme and host of `APIBaseURL`), the URL is allowed only when `u.Path` starts with the API base's path plus `/`. An attachment path under it gets `redirect=false` set. The result is `u.String()`.
    6. Anything else is `errImageNotAllowed`.
  - The attachment regexp, applied to the path after the gateway prefix (or the site root): `^/(?:secure/(attachment|thumbnail)/(\d+)(?:/.*)?|rest/api/[23]/attachment/(content|thumbnail)/(\d+))$`. `secure/attachment` maps to `content`.
  - `GET /api/instances/{id}/image?src=…` returns `200` with the upstream type and bytes, plus `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'` and `Cache-Control: no-store`. Errors:
    - a missing or empty `src` → `400 invalid_request`
    - `errImageNotAllowed` → `400 image_not_allowed`
    - `ErrRedirectOffHost`, `ErrNotImage` or `ErrImageTooLarge` → `502 image_refused`
    - Jira 404 → `404 image_not_found`
    - an unknown instance → `404 instance_not_found`
    - anything else → `writeInstanceError`
  - The handler runs `Image` under `context.WithTimeout(r.Context(), issueFetchTimeout)`, as `handleCreatePin` in `pins.go` does.
  - `var imageMaxBytes int64 = 10 << 20`. It is a `var` only so the test can lower it.

- [ ] **Step 1: Write the failing tests.**
  - `TestImageTarget`, pure and table-driven. Site is `https://ridge.atlassian.net`, API base `https://api.atlassian.com/ex/jira/c1`.

| case | src | want |
| --- | --- | --- |
| relative attachment | `/secure/attachment/10001/shot.png` | `https://api.atlassian.com/ex/jira/c1/rest/api/3/attachment/content/10001?redirect=false` |
| absolute site attachment | `https://ridge.atlassian.net/secure/attachment/10001/shot.png` | same |
| site REST content | `https://ridge.atlassian.net/rest/api/2/attachment/content/7` | `…/c1/rest/api/3/attachment/content/7?redirect=false` |
| site thumbnail | `/secure/thumbnail/7/x.png` | `…/c1/rest/api/3/attachment/thumbnail/7?redirect=false` |
| emoticon | `/images/icons/emoticons/smile.png` | `https://ridge.atlassian.net/images/icons/emoticons/smile.png` |
| own gateway prefix | `https://api.atlassian.com/ex/jira/c1/rest/api/3/attachment/content/7` | `…?redirect=false` |
| other cloud id | `https://api.atlassian.com/ex/jira/c2/rest/api/3/attachment/content/7` | `errImageNotAllowed` |
| dot-dot escape | `https://api.atlassian.com/ex/jira/c1/../c2/rest/api/3/attachment/content/7` | `errImageNotAllowed` |
| encoded dot-dot escape | `https://api.atlassian.com/ex/jira/c1/%2e%2e/c2/rest/api/3/attachment/content/7` | `errImageNotAllowed` |
| upper-case gateway host | `https://API.ATLASSIAN.COM/ex/jira/c1/rest/api/3/attachment/content/7` | `https://api.atlassian.com/ex/jira/c1/rest/api/3/attachment/content/7?redirect=false` (allowed; the host compares case-insensitively) |
| other host | `https://evil.example/x.png` | `errImageNotAllowed` |
| scheme-relative other host | `//evil.example/x.png` | `errImageNotAllowed` |
| userinfo | `https://ridge.atlassian.net@evil.example/x.png` | `errImageNotAllowed` |
| data URL | `data:image/png;base64,AAAA` | `errImageNotAllowed` |
| relative, no site URL | `/secure/attachment/1/a.png` with `SiteURL ""` | `errImageNotAllowed` |

  - `TestGetImage`, table-driven over two `httptest` servers: the gateway (API base `G.URL + "/ex/jira/c1"`) and the site (`S.URL`). Seed with `seedInstance`.
    - A gateway attachment returns 200 `image/png`, and the gateway saw basic auth and `redirect=false`.
    - A site emoticon returns 200, and the site saw no `Authorization`.
    - Another host → 400 `image_not_allowed`.
    - A gateway answering 302 to `S.URL` → 502 `image_refused`.
    - `text/html` → 502. Over the cap → 502: `imageMaxBytes` is a package `var`, and the test lowers it to 10 and restores it with `t.Cleanup`.
    - Gateway 404 → 404 `image_not_found`.
    - An unknown instance → 404 `instance_not_found`.
    - No `src` → 400 `invalid_request`.
    - The 200 response carries the three headers.

- [ ] **Step 2: Stub, then watch them fail.** Add `imageTarget` returning `"", nil`, and register the route with a handler that writes `501`. Run: `docker compose run --build --rm --no-deps app go test ./internal/server/ -run 'TestImageTarget|TestGetImage' -v`. Expected: FAIL on the `want` comparison in every "→ URL" row, on `errors.Is(err, errImageNotAllowed)` in every refused row, and on the status in `TestGetImage`.

- [ ] **Step 3: Implement**, and register `GET /api/instances/{id}/image`. In the design doc, add `GET /api/instances/:id/image?src=   one description image, fetched with the instance's credentials; own site or gateway prefix only (#14)`.

- [ ] **Step 4: Run the tests and watch them pass**, then `make test-go`. Mutations, restoring after each:
  - Compare the gateway by host instead of by prefix. "other cloud id" fails.
  - Drop the `path.Clean` check. "dot-dot escape" and "encoded dot-dot escape" fail.
  - Run the clean check on the raw `src` instead of `u.Path`. "encoded dot-dot escape" fails.
  - Skip the re-base. The gateway sees no request and the site 401s, so the attachment case fails.

- [ ] **Step 5: Commit** — `git add internal/server/image.go internal/server/image_test.go internal/server/server.go docs/superpowers/specs/2026-08-04-thatapp-design.md && git commit -m "feat(server): proxy description images from the instance's own Jira only (#14)"`

---

### Task 5: Avatars, the layout choice and the details API in the browser

**Files:**
- Create: `web/src/avatar.ts`, `web/src/avatar.test.ts`, `web/src/details-layout.ts`, `web/src/details-layout.test.ts`
- Modify: `web/src/types.ts`, `web/src/api.ts`, `web/src/styles.css`

**Interfaces:**
- types.ts:
```ts
export interface IssueDetails { instanceId: number; issueKey: string; summary: string; status: string; priority: string;
  reporter: { accountId: string; displayName: string } | null; descriptionHtml: string; siteUrl: string; url: string }
export interface DetailsTicket { instanceId: number; issueKey: string; instanceName: string; instancePosition?: number; summary?: string }
```
- api.ts: `getIssueDetails(instanceId: number, issueKey: string, signal: AbortSignal): Promise<IssueDetails>`. It calls `/api/issues/${instanceId}/${encodeURIComponent(issueKey)}`.
- avatar.ts:
  - `avatarHue(accountId: string): number`, one of `0, 30, …, 330`.
  - `initials(displayName: string): string`.
  - `paintAvatar(el: HTMLElement, accountId: string, displayName: string): void` adds `that-avatar`, sets `--h` and the text, and sets `aria-hidden="true"`, because the name sits beside it.
- details-layout.ts: `type DetailsLayout = "above" | "beside"`, `detailsLayout(): DetailsLayout` and `setDetailsLayout(layout: DetailsLayout): void`, with the key `ticket-details-layout`.
- styles.css adds `.that-avatar`: 22px square, `rounded 999px`, inline-flex centred, `flex: none`, 10px bold. The colours are `background: light-dark(oklch(0.60 0.13 var(--h) / .18), oklch(0.72 0.12 var(--h) / .32))` and `color: light-dark(oklch(0.42 0.12 var(--h)), oklch(0.86 0.08 var(--h)))`. These are the drawing's `.m-av` and `.pt.light .m-av`. It is a rule and not a token, for the reason `.that-dot` gives.

- [ ] **Step 1: Write the failing tests.**
  - avatar.test.ts:
    - `avatarHue("5b10ac8d82e05b22cc7d4ef5")` gives the same number on two calls, and it is a multiple of 30 in `[0, 330]`.
    - Twelve fixed ids together cover at least 6 distinct hues, so the function is not constant.
    - Pin one exact value computed by hand from FNV-1a, so a changed hash fails.
    - `initials`: "Mark Jansen" → "MJ", "Sanne de Vries" → "SV", "Cher" → "C", "  " → "?", "Émile Zola" → "ÉZ", "𝒜lice Bob" → "𝒜B".
    - `paintAvatar` on a happy-dom span sets `style.getPropertyValue("--h")` and the text.
  - details-layout.test.ts: absent → "above"; after `setDetailsLayout("beside")` → "beside"; junk stored → "above"; a `localStorage` whose `getItem` throws → "above".

- [ ] **Step 2: Stub, then watch them fail.** Export the functions with stubs: `avatarHue` returns 0, `initials` returns `""`, `detailsLayout` returns `"beside"`, and the setters do nothing. Run: `docker compose run --build --rm --no-deps web node --test src/avatar.test.ts src/details-layout.test.ts`. Expected: FAIL on the coverage count (1 < 6), on `initials("Mark Jansen") === "MJ"`, and on the default `"above"`.

- [ ] **Step 3: Implement.** FNV-1a: `h = 0x811c9dc5`, and for each code unit `h ^= c; h = Math.imul(h, 0x01000193) >>> 0`. The hue is `(h % 12) * 30`.

- [ ] **Step 4: Run the tests and watch them pass**, then `make test-web tsc lint`. Mutations, restoring after each:
  - `% 12` becomes `% 1`. The coverage test fails.
  - Take initials with `[0]` instead of `Array.from`. The "𝒜" case fails.

- [ ] **Step 5: Commit** — `git add web/src/avatar.ts web/src/avatar.test.ts web/src/details-layout.ts web/src/details-layout.test.ts web/src/types.ts web/src/api.ts web/src/styles.css && git commit -m "feat(web): coloured-initial avatars, the remembered layout and the details read (#14)"`

---

### Task 6: The description: sanitise, rewrite, adopt

**Files:**
- Create: `web/src/rendered-html.ts`, `web/src/rendered-html.test.ts`, `web/src/sanitizer.d.ts`

**Interfaces:**
- sanitizer.d.ts:
```ts
interface SanitizerConfig { removeElements?: string[]; attributes?: string[] }
interface SetHTMLOptions { sanitizer?: SanitizerConfig }
interface Element { setHTML?(html: string, options?: SetHTMLOptions): void }
```
- rendered-html.ts:
  - `imageProxyURL(instanceId: number, src: string): string` returns `/api/instances/${id}/image?src=${encodeURIComponent(src)}`.
  - `rewriteRendered(root: Element, instanceId: number, siteUrl: string): void` is the pure walk:
    - Every `img` gets `src = imageProxyURL(id, raw src)`, or is removed when it has none. `srcset` is removed.
    - Every `a[href]`:
      - It resolves with `new URL(href, siteUrl || undefined)`. A relative `href` with an empty `siteUrl` throws, and the link is replaced by its text.
      - It keeps `http:`, `https:` and `mailto:`. Any other scheme is replaced by its text.
      - It sets `target="_blank"` and `rel="noopener"`.
  - `renderedDescription(html: string, instanceId: number, siteUrl: string): DocumentFragment`:
    - With `Element.prototype.setHTML`: create `document.implementation.createHTMLDocument("")`, call `holder.setHTML(html, { sanitizer: { removeElements, attributes } })` on a `div` **of that inert document**, `rewriteRendered(holder, …)`, then move the children into a `DocumentFragment` of the live document with `document.adoptNode`. The inert document has no browsing context, so nothing loads before the rewrite. The `removeElements` and `attributes` lists are in the header.
    - Without `setHTML`: a fragment holding one text node, the `textContent` of `new DOMParser().parseFromString(html, "text/html").body`.

- [ ] **Step 1: Write the failing tests** (happy-dom; build `root` with `innerHTML`, which happy-dom never executes):
  - `<img src="/secure/attachment/1/a.png">` → `getAttribute("src")` is `/api/instances/3/image?src=%2Fsecure%2Fattachment%2F1%2Fa.png`.
  - An `img` with `srcset` keeps no `srcset`. An `img` with no `src` is removed.
  - `<a href="/browse/NW-1">` with the site `https://ridge.atlassian.net` → `href` is `https://ridge.atlassian.net/browse/NW-1`, `target` is `_blank` and `rel` is `noopener`.
  - The same link with the site `""` → there is no `a`, and the text survives.
  - `<a href="mailto:x@y.z">` is kept. `<a href="ftp://x">` becomes text.
  - `renderedDescription` under happy-dom (no `setHTML`) → the fragment's `textContent` equals the HTML's text, and it holds no element nodes.
  The safety cases (`<script>`, `on*`, `javascript:`, `<iframe>`) need a real browser and are in Task 9b.

- [ ] **Step 2: Stub, then watch them fail.** Export the three functions with stubs: `imageProxyURL` returns `""`, `rewriteRendered` does nothing, and `renderedDescription` returns an empty fragment. Run: `docker compose run --build --rm --no-deps web node --test src/rendered-html.test.ts`. Expected: FAIL on the rewritten `src` (`"/secure/attachment/1/a.png"` is not the proxy URL) and on the fallback's `textContent`.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run the tests and watch them pass**, then `make test-web tsc lint`. Mutations, restoring after each:
  - Resolve against `location.href` when `siteUrl` is empty. The no-site case fails.
  - Drop the `srcset` removal. Its case fails.

- [ ] **Step 5: Commit** — `git add web/src/rendered-html.ts web/src/rendered-html.test.ts web/src/sanitizer.d.ts && git commit -m "feat(web): sanitise Jira's description HTML and route its images through the proxy (#14)"`

---

### Task 7: Marked keys and the one delegated listener

**Files:**
- Create: `web/src/ticket-key.ts`, `web/src/ticket-key.test.ts`

**Interfaces:**
- ticket-key.ts, kept tiny because it is in the entry bundle:
  - `markDetailsKey(el: HTMLElement, t: DetailsTicket): void` sets `data-details-instance`, `data-details-key`, `data-details-instance-name`, and also `data-details-position` and `data-details-summary` when known. When `el` is not an `<a>`, it also sets `role="button"` and `tabindex="0"`.
  - `detailsTicketOf(el: Element): DetailsTicket | null`.
  - `isPlainClick(e: MouseEvent): boolean`, which is `e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey`.
  - `listenForDetailsKeys(root: Document, open: (t: DetailsTicket, opener: HTMLElement) => void): void`:
    - On `click`: `closest("[data-details-key]")`. If `isPlainClick`, call `preventDefault()` and then `open`.
    - On `keydown`: Enter or Space on a marked element that is **not** an `<a>` (an anchor already turns Enter into a click) calls `preventDefault()` and then `open`.
  - Task 9a wires it into `main.ts`.

- [ ] **Step 1: Write the failing tests** in `ticket-key.test.ts`, with happy-dom events:
  - `isPlainClick` is true for a plain left click. It is false for `ctrlKey`, `metaKey`, `shiftKey`, `altKey` and `button: 1`.
  - `listenForDetailsKeys`: a plain click on an `<a data-details-key>` calls `open` once, with the ticket from the dataset, and `defaultPrevented` is true. A Ctrl-click calls nothing and does not prevent the default.
  - Enter on a marked span opens. Enter on a marked `<a>` does not open from `keydown`.
  - `markDetailsKey` on a span sets `role` and `tabindex`. On an `<a>` it sets neither.
  - `detailsTicketOf` round-trips a ticket with and without the position and summary.

- [ ] **Step 2: Stub, then watch them fail on the assertions.** Export the four functions with stub bodies (`isPlainClick` returns `false`, `detailsTicketOf` returns `null`, the other two do nothing). Run: `docker compose run --build --rm --no-deps web node --test src/ticket-key.test.ts`. Expected: FAIL on `assert.equal(isPlainClick(plain), true)` and on the `open` call count (0 ≠ 1).

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run the tests and watch them pass**, then `make test-web tsc lint`. Mutations: `isPlainClick` ignores `ctrlKey` → the Ctrl case fails; the keydown branch also fires on `<a>` → "Enter on a marked `<a>`" fails. Restore after each.

- [ ] **Step 5: Commit** — `git add web/src/ticket-key.ts web/src/ticket-key.test.ts && git commit -m "feat(web): keys carry their ticket, and a plain click is told from a modified one (#14)"`

---

### Task 8: The modal's paint functions and styles

**Files:**
- Create: `web/src/ticket-details.ts`, `web/src/ticket-details.test.ts`
- Modify: `web/src/icons.ts` (+ `icons.test.ts` if it lists names), `web/src/styles.css`

**Interfaces:**
- Consumes: `IssueDetails`, `DetailsTicket` (Task 5), `paintAvatar`, `DetailsLayout` (Task 5), `paintInstanceDot`, `iconMarkup`, `alertFor`, `dialogButton`.
- ticket-details.ts:
  - `type DetailsState = { kind: "loading" } | { kind: "failed"; message: string } | { kind: "loaded"; details: IssueDetails; description: DocumentFragment }`
  - `paintHeader(head: HTMLElement, t: DetailsTicket, details: IssueDetails | null, onClose: () => void): void`
  - `paintBody(dialog: HTMLDialogElement, state: DetailsState, layout: DetailsLayout, on: { retry(): void; toggle(): void }): HTMLElement | null`. It returns the `that-estimate` host when loaded, and otherwise null. It sets `dialog.dataset.layout` and the width class.
- icons.ts gains `"layout-beside"` (`<rect x="4" y="4.5" width="16" height="15" rx="2"/><path d="M14.5 4.5v15"/>`) and `"layout-above"` (`… <path d="M4 9.5h16"/>`), as drawn.

**The modal's measurements** — Task 8 paints them and Task 9b's e2e measures them:
- **The dialog:**
  - `bg-raised text-ink shadow-dialog border-edge rounded-md border m-auto open:flex flex-col p-0`
  - `max-h-[calc(100dvh-64px)]` (the overlay's 28px padding on each side, plus `max-height: calc(100% - 8px)`)
  - `max-w-[calc(100vw-2rem)]`
  - `w-[680px]` in A and `w-[920px]` in B
  - `aria-label="{KEY} details"`
  - Use `open:flex`, never a bare `flex`. A dialog given `display: flex` shows while closed.
- **The header** (`.m-head`) is `px-5 pt-4 pb-[14px] border-b border-edge`.
- **The id row** (`.m-idrow`) is `flex items-center gap-2 text-xs font-bold tracking-[0.16em] uppercase text-ink-muted`. It holds:
  - the instance dot (`paintInstanceDot`, when the position is known)
  - the instance name
  - a `·` separator (`aria-hidden`)
  - the key, `font-mono text-[13px] tracking-normal normal-case text-ink`
  - a `flex-1` spacer
  - "Open in Jira": `inline-flex items-center gap-1.5 text-primary text-[13px] tracking-normal normal-case mr-1.5 hover:underline`, `target=_blank rel=noopener`, with the `external` icon at 14px. It shows only when the details have landed and `url !== ""`.
  - the Close button: the entry dialog's 34px icon button, with `margin-right: 0`
- **The title** (`.m-title`) is an `h2`, `mt-2 text-lg font-bold tracking-[-0.02em] text-ink`. It shows the details' summary, or until then the caller's summary. With neither, there is no `h2`.
- **The details** (`dl`):
  - `dt`: `text-[11.5px] font-bold tracking-[0.14em] uppercase text-ink-muted mb-1`
  - `dd`: `text-sm text-ink`
  - Status chip (`.m-status`): `inline-block px-2 py-0.5 rounded-sm text-[13px] font-bold`, with the background `color-mix(in oklab, var(--color-ink-muted) 18%, transparent)` from a `.that-status-chip` rule in styles.css.
  - Reporter: `inline-flex items-center gap-2 whitespace-nowrap`, avatar then name.
  - The estimate `dd` holds #27's `that-estimate` with `min-width: 200px`.
- **A, one column:**
  - the scroll area (`.m-scroll`) is `overflow-y-auto px-5 pt-1 pb-[18px]`, holding the details then the description
  - the details row (`.m-meta.row`) is `grid grid-cols-[auto_auto_auto_1fr_auto] gap-[18px] py-[14px] border-b border-edge items-start`
  - the toggle sits in the fifth cell (`.m-ltwrap`): `flex justify-end items-start`
- **B, details beside:**
  - the columns (`.m-cols`) are `grid grid-cols-[1fr_260px] min-h-0 overflow-hidden`
  - the left column is the scroll area (`.m-scroll`), with the description only
  - the aside (`.m-side`) is `border-l border-edge px-[18px] py-4 overflow-y-auto`
  - its details list (`.m-meta.stack`) is `relative flex flex-col gap-4`
  - the toggle wrap is `absolute -top-1.5 -right-2`
- **The toggle:**
  - a 34px icon button with an 18px icon: `layout-beside` in A, `layout-above` in B
  - `aria-label` "show details beside" or "show details above", with the same text in `that-tooltip below anchor="end"`
  - it is a top-layer popover, so the scroll area cannot clip it
- **The section** (`.m-sec`) is `pt-4`. Its `h3` (`.m-h`) is "Description", `mb-2 text-[11.5px] font-bold tracking-[0.14em] uppercase text-ink-muted`.
- **`.that-rich` in styles.css** holds the foreign HTML:
  - the block: 14.5px, `max-width: 72ch`, `line-height: 1.55`, `--color-ink`
  - `p`: `margin 0 0 10px`
  - `ol` and `ul`: `margin 0 0 10px; padding-left 22px`, with list-style restored (Preflight strips it)
  - `a`: `--color-primary`, underlined
  - `code`: mono 13px, background `color-mix(in oklab, var(--color-ink-muted) 16%, transparent)`, `padding 1px 5px`, radius 3px
  - `pre`: `margin 0 0 10px`, `padding 10px 12px`, radius 4px, `--color-surface` background, `overflow-x: auto`, `white-space: pre`
  - `pre code`: no background and no padding
  - `img`: `max-width: 100%; height: auto`
  - `strong`: bold
  - `em`: italic
- **Loading, failure and empty.** The loading line is `text-sm text-ink-muted`, inside the same scroll area. The failure is `that-alert` plus the Retry `that-button` with `mt-3`. An empty description is "No description." in muted text.

- [ ] **Step 1: Write the failing tests** in `ticket-details.test.ts`, on a happy-dom `dialog`:
  - loading → the body text is "Loading…", there is no toggle, and the header has no "Open in Jira".
  - failed → the alert's `message` attribute is "Could not read NW-812: the Jira site could not be reached", and there is a button labelled "Retry".
  - loaded in A → `dataset.layout` is "above"; there is a `dl` with dt texts `["Status","Reporter","Priority","Estimate"]`; the toggle's `aria-label` is "show details beside"; the description section follows the `dl` in the same scroll area.
  - loaded in B → the `dl` sits in the `aside`; the toggle reads "show details above"; the description sits in the other column.
  - reporter null → the `dd` reads "—". Empty description → "No description.".
  - the avatar text is "MJ".
  - the header with no position has no dot. With `url ""`, there is no "Open in Jira".

- [ ] **Step 2: Stub, then watch them fail on the assertions.** Export `paintHeader` and `paintBody` with empty bodies (`paintBody` returns `null`). Run: `docker compose run --build --rm --no-deps web node --test src/ticket-details.test.ts`. Expected: FAIL on the first text assertion (`"" !== "Loading…"`).

- [ ] **Step 3: Implement** to the measurements above.

- [ ] **Step 4: Run the tests and watch them pass**, then `make test-web tsc lint`. Mutations: paint the B layout's `dl` into the scroll column → the B case fails; render a null reporter as `""` → the "—" case fails. Restore after each.

- [ ] **Step 5: Commit** — `git add web/src/ticket-details.ts web/src/ticket-details.test.ts web/src/icons.ts web/src/icons.test.ts web/src/styles.css && git commit -m "feat(web): paint the ticket details in both layouts (#14)"`

---

### Task 9a: `that-ticket-details` opens, loads, fails and closes

**Files:**
- Create: `web/src/components/that-ticket-details.ts`, `.claude/e2e/tests/ticket-details.spec.ts`
- Modify: `web/src/main.ts`, `web/src/components/that-ticket-row.ts`, `.claude/e2e/tests/today.spec.ts`

**Interfaces:**
- Consumes: Tasks 5–8, `getIssueDetails`, `listEstimates`, `estimateFor`, `that-estimate.show`.
- main.ts: `listenForDetailsKeys(document, (t, opener) => void import("./components/that-ticket-details").then((m) => m.openTicketDetails(t, opener)))`.
- components/that-ticket-details.ts:
  - `openTicketDetails(t: DetailsTicket, opener: HTMLElement): void` appends a `that-ticket-details` to `document.body`. That puts it last in the top layer, so it stacks above an open entry or stop dialog. It then calls `showModal()`.
  - **The read.** `load()` aborts the previous `AbortController`, if any, and starts the read with a new one. Retry calls `load()` too. On `close`, it aborts the current controller, refocuses `opener` if `opener.isConnected`, then removes itself.
  - **A late answer.** Before painting, check `signal.aborted` on the read's own signal. An aborted read paints nothing. There is no load counter.
  - **The estimate.** After the details land, it calls `listEstimates()`, then `estimate.show(estimateFor(list, id, key))`. If that call fails, the bar stays undrawn, as in #27.
  - **The toggle** (exercised in Task 9b) calls `setDetailsLayout` and repaints the body from the held state, without fetching again. After the repaint, focus goes to the new toggle.
- Registers `that-estimate`, `that-alert`, `that-button` and `that-tooltip` by importing them.
- that-ticket-row.ts: the key, whether link or span, gets `markDetailsKey` with `{instanceId, issueKey, instanceName, instancePosition, summary}` from its attributes. The key tooltip text becomes "show details". Other key sites are Task 10.

- [ ] **Step 1: Write the failing e2e tests** in `ticket-details.spec.ts`. Stub Today as `estimate.spec.ts`'s `stub()` does, with `NW-812` on instance 1 "Ridgeline", site `https://jira.example.test`. Stub `/api/estimates` with 8h, 4h 30m and 1h 00m. `detailsRoute(page, body | status)` stubs `**/api/issues/1/NW-812`. Use `page.on("pageerror")` to fail any test that throws. Tests:
  - "a plain click on a Today key opens the modal with the ticket's details": status, reporter "Mark Jansen" with avatar "MJ", priority, the estimate line "1h 30m left of the 8h 00m estimate", the description text, and "Open in Jira" with the browse `href`.
  - "Ctrl-click on a Today key opens Jira, not the modal": `click({ modifiers: ["ControlOrMeta"] })` → `context.waitForEvent("page")`, and no `dialog[open]`. Fulfil `**/jira.example.test/**` with 200 so nothing reaches DNS.
  - "loading shows the known header and Loading…": hold the route; the header has the key and the summary, and the body is "Loading…". Then release.
  - "failure says what failed, and Retry loads it": 502 `instance_unreachable` → the line and Retry; the next answer is 200, so after Retry the details show.
  - "closing during the fetch ignores the answer": hold, press Escape, then open `NW-806` (its own stub), then release `NW-812`'s response. The open modal names NW-806 only, and there is no page error.
  - "a Retry supersedes the read before it": hold the first answer, press Retry, answer the second, then release the first. The body shows the second answer.
  - "focus moves into the modal, Escape closes it, and focus returns to the key": on open, `document.activeElement` is inside the `dialog`.

- [ ] **Step 2: Watch them fail on the assertions.** Create the component with `openTicketDetails` as a no-op, and wire `main.ts` and the Today key, so the build loads. Run: `make test-e2e E2E_ARGS=tests/ticket-details.spec.ts`. Expected: FAIL on `expect(page.locator('dialog[aria-label="NW-812 details"]')).toBeVisible()`. The Ctrl-click test may pass already: note it, then confirm it fails under the `isPlainClick` mutation in Step 4.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run the tests and watch them pass** in both browsers. Then run `make test-web tsc lint`, then `make test-e2e E2E_ARGS="tests/today.spec.ts tests/tooltip.spec.ts tests/table-keys.spec.ts tests/keyboard-audit.spec.ts tests/estimate.spec.ts"`. Update the assertions that read "open in Jira" on Today to "show details". Mutations, restoring after each:
  - Don't abort on reload or on close. "closing during the fetch" and "a Retry supersedes" fail.
  - `isPlainClick` ignores `ctrlKey`. The Ctrl-click e2e fails.
  - Use a bare `flex` instead of `open:flex`. Confirm which test catches it; if none does, add an assertion that no `dialog` is visible after close.
  - Call `listEstimates()` beside the details read instead of after it, with the stub answering the figures only once the details route has been hit. The estimate assertion fails.

- [ ] **Step 5: Commit** — `git add web/src/components/that-ticket-details.ts web/src/main.ts web/src/components/that-ticket-row.ts .claude/e2e/tests/ticket-details.spec.ts .claude/e2e/tests/today.spec.ts && git commit -m "feat(web): a key opens the ticket's details in a modal (#14)"`

---

### Task 9b: The two layouts and the description, measured in the browser

**Files:**
- Modify: `web/src/components/that-ticket-details.ts` (only if a test finds a gap), `.claude/e2e/tests/ticket-details.spec.ts`

**Interfaces:**
- Consumes: Task 9a's modal, Task 8's measurements, Task 6's `renderedDescription`.

- [ ] **Step 1: Write the failing e2e tests** in `ticket-details.spec.ts`, with Task 9a's stubs:
  - "the layout toggle switches, and the choice is remembered":
    - A is 680px wide, and the toggle sits at the right end of the details row (its box's right edge is within 1px of the `dl`'s).
    - Click it. B is 920px, the aside is 260px, and the toggle is at the top right of the aside.
    - Reload and reopen. B again.
  - "the toggle's tooltip is fully visible in both layouts": hover the toggle; the tooltip is visible, its box lies inside the viewport, its top is at or below the toggle's bottom (it opens downward), and it is not clipped by the scroll area. Check that `document.elementsFromPoint` at the tooltip's centre includes the tooltip.
  - "in details beside, the text scrolls and the details stay": use a long description. Scroll the left column by 400px; the aside's `boundingBox().y` is unchanged and the column's `scrollTop > 0`.
  - "the modal stops at the window's height": in a 1280×700 viewport, the dialog's height is at most 700−64, and the scroll area scrolls.
  - "code blocks keep their line breaks": feed `<pre><code>a\nb</code></pre>`; the `pre`'s computed `white-space` is `pre` or `pre-wrap`, and its box is taller than one line.
  - "the description is sanitised":
    - First assert `await page.evaluate(() => typeof Element.prototype.setHTML === "function")` in this project. If it is false, the task is blocked; do not fall back silently.
    - Feed `<p>ok</p><script>window.__p=1</script><img src="x" onerror="window.__p=2"><a href="javascript:window.__p=3">j</a><iframe src="https://jira.example.test/f"></iframe><b onclick="window.__p=4">b</b>`.
    - In `.that-rich`, assert: 0 `script`, 0 `iframe`, no attribute whose name starts with `on`, and an `a` that either has no `href` or one not starting with `javascript:`.
    - Click the `b` and the link. `window.__p` is `undefined`.
  - "elements the sanitiser does not know keep their text": feed `<font color="red">f</font><time>t</time><details><summary>s</summary>d</details>`; the `.that-rich` text contains `f`, `t`, `s` and `d`.
  - "an image renders inline through the endpoint and never from Jira":
    - Feed `<p><img src="/secure/attachment/10001/shot.png" alt="shot"></p>`, with `context.route("**/jira.example.test/**")` recording requests.
    - Stub `**/api/instances/1/image**` with a 1×1 PNG (a base64 constant), recording its `src` query.
    - The `img` has `naturalWidth` 1, the recorded `src` is `/secure/attachment/10001/shot.png`, and the Jira route recorded nothing.
  - "description links open in a new tab, and relative ones without a site are text".

- [ ] **Step 2: Watch them fail on the assertions.** Before running, apply each mutation in Step 4 in turn: the tests are written after Task 9a's implementation, so a RED that the code already satisfies is proven by the mutation instead. Run: `make test-e2e E2E_ARGS=tests/ticket-details.spec.ts`. Any test that fails on the unmutated build names a gap; fix it in Step 3.

- [ ] **Step 3: Implement** whatever the failing tests name.

- [ ] **Step 4: Run the tests and watch them pass** in both browsers. Mutations, restoring after each:
  - `setHTML` into a `div` of the **live** document. The "never from Jira" assertion fails.
  - Restore an `elements` allow list in the sanitiser config. "elements the sanitiser does not know keep their text" fails.
  - Drop `white-space: pre` from `.that-rich pre`, with Preflight's normal wrapping. The code-block test fails.
  - Skip `setDetailsLayout` in the toggle. The "remembered" assertion fails.
  - Give the aside the description too (B paints both into the scrolling column). The "details stay" test fails.

- [ ] **Step 5: Commit** — `git add web/src/components/that-ticket-details.ts .claude/e2e/tests/ticket-details.spec.ts && git commit -m "test(web): the details modal's layouts, sanitiser and images in both browsers (#14)"`

---

### Task 10: Every other key opens it

**Files:**
- Modify: `web/src/week-grid.ts`, `web/src/components/that-issue-search.ts`, `web/src/components/that-entry-dialog.ts`, `web/src/components/that-stop-dialog.ts`, `web/src/timer-state.ts`, `web/src/rail.ts`
- Test: `.claude/e2e/tests/ticket-details.spec.ts`, plus the existing specs that read "open in Jira" (`week.spec.ts`, `search.spec.ts`, `cut-text.spec.ts`)

**Interfaces:**
- Consumes: `markDetailsKey` (Task 7), the modal (Task 9a).
- **Week** (`keyLink` in `week-grid.ts`): mark the key from the `WeekRow` (instance id, name, position, summary). Its tooltip text becomes "show details".
- **Search** (`keyLabel` in `that-issue-search.ts`): mark the key from the `IssueHit`. The tooltip becomes "show details". A span key now has `tabindex=0`, so it also gets `data-control-index="key"`, as the link does. Otherwise `captureFocus` drops focus on a repaint (see the comment above `keyLabel`).
- **The entry dialog:** mark the header's key span from `EntryTicket`.
- **The stop dialog:** mark the title's key span. `confirmStop` takes positional arguments today: `(instanceId, issueKey, nextIssueKey, elapsed, commit)`. It gains `instanceName: string` and `instancePosition: number` after `issueKey`, and `ThatStopDialog` gains the two fields. `timer-state.ts` passes `shown.instanceName` and `shown.instancePosition`.
- **The rail** (`runningTimerLine`): mark the key from `RunningTimer`. There is no summary, so the loading header shows only the key and the instance.
- No key site adds its own click handler. The one delegated listener does it.

- [ ] **Step 1: Write the failing e2e tests** in `ticket-details.spec.ts`, one `test.describe` per site, each asserting `dialog[aria-label="NW-812 details"]` opens on a plain click:
  - "Week key": also Ctrl-click → a new page, and no modal.
  - "middle-click on a Week key opens Jira": `click({ button: "middle" })` → a new page, and no modal.
  - "search key": type in the search panel, then click a hit's key.
  - "entry dialog key, stacked":
    - Open the entry dialog from Today, then click its key. Both dialogs are open, and the modal is on top: `elementFromPoint` at the modal's centre is inside it.
    - Press Escape. Only the modal closes, the entry dialog is still `[open]`, and `document.activeElement` is the entry dialog's key.
    - Hover the modal's toggle and press Escape. The tooltip closes and the modal stays (#267's rule).
  - "entry dialog key opens on Enter": Tab to it, press Enter, and the modal opens.
  - "stop dialog key": stub a running timer as `timer.spec.ts` does, open the stop dialog from the rail, and click the key.
  - "rail key": with a running timer, clicking the rail's key opens the modal. Its loading header (held) shows the key and the instance, and has no `h2`.

- [ ] **Step 2: Watch them fail.** Run: `make test-e2e E2E_ARGS=tests/ticket-details.spec.ts`. Expected: FAIL on `toBeVisible()` for `dialog[aria-label="NW-812 details"]` at each new site, because those keys are not marked yet. The middle-click and Ctrl-click Week tests may already pass; prove them with the mutation in Step 4.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run the tests and watch them pass** in both browsers. Then run `make test-web tsc lint`, then `make test-e2e E2E_ARGS="tests/week.spec.ts tests/search.spec.ts tests/cut-text.spec.ts tests/entries.spec.ts tests/timer.spec.ts tests/table-keys.spec.ts tests/keyboard-audit.spec.ts tests/tooltip.spec.ts"`, updating "open in Jira" to "show details". Mutations, restoring after each: make the listener skip the `isPlainClick` check, and the Week Ctrl-click test fails (middle-click fires `auxclick`, not `click`, so its test guards the browser's own behaviour and is expected to stay green). Then leave the search span key without `data-control-index`. Arrow-key navigation over a span key in `search.spec.ts` (or a new assertion) loses focus. Restore.

- [ ] **Step 5: Commit** — `git add web/src .claude/e2e/tests && git commit -m "feat(web): keys in Week, search, both dialogs and the rail open the details (#14)"`

---

### Task 11: The design of record draws the modal

**Files:**
- Modify: `docs/superpowers/specs/2026-09-03-today-and-week-design.md`, `docs/superpowers/specs/2026-08-20-visual-design-language.md`, `docs/superpowers/prototypes/2026-09-03-app-prototype.html`

- [ ] **Step 1: The today-and-week design.** Add a section "## The ticket details modal" after "The entries dialog". It covers:
  - what the modal shows, and the two layouts with their widths (680px and 920px, details column 260px)
  - where the toggle sits and its tooltips; that the choice is remembered per browser; the height cap and the scrolling
  - plain-click against Ctrl, Meta and middle click, and stacking over the dialogs
  - loading and failure; the image proxy and its guards, in one sentence
  - the builder's calls from this plan's header that the owner should see
  
  Change the bullet "**The key is the link**" to say that a plain click opens the details and a modified click opens Jira.
- [ ] **Step 2: The visual language.** Add "## Avatars" after "Instance identity":
  - the 12 hues, 30° apart, hashed from the account id
  - the two light and dark formulas, from `.that-avatar`
  - the 22px size
  - that avatar hues are not instance hues: they appear only on round avatars, and the instance rules (the 25° spacing from role hues) do not apply to them
- [ ] **Step 3: The prototype.** Never add a doctype.
  - Copy the drawing's `m-*` rules (lines 15–74, without `.m-layouts`) into the prototype's `<style>`.
  - Copy the `A` and `B` strings and `show()` from its last `<script>`, **without** the Comments `<section>` (#34).
  - Replace each string's 6px `.m-est` with the prototype's own `.m-est` from #27, reading 1h 30m left of 8h.
  - Wire a click on RIDGE-5301's key in Today's table to open the overlay in A. The in-modal toggle switches the layout. A click on the overlay outside the sheet closes it.
- [ ] **Step 4: Capture in the companion frame, in both themes, as #27's Task 12 Step 3 did.**
  - `S=/tmp/claude-1001/s/<session>/scratchpad`. Frame the prototype into `$S/proto-framed-14.html`.
  - Use a throwaway `.claude/e2e/tests/zz-capture-14.spec.ts`, never `git add`ed. It opens the modal, screenshots A, toggles and screenshots B, in dark, then clicks `#lm-toggle` and repeats in light.
  - It writes `/scratch/shots-14/prototype-{a,b}-{dark,light}.png`.
  - Run it with `-v $S:/scratch --project=firefox`. Delete the spec, and look at all four images.
- [ ] **Step 5: Commit** — `git add docs/superpowers/specs/2026-09-03-today-and-week-design.md docs/superpowers/specs/2026-08-20-visual-design-language.md docs/superpowers/prototypes/2026-09-03-app-prototype.html && git commit -m "docs: the ticket details modal in the design and the prototype (#14)"`

---

### Task 12: Compare with the drawing, take screenshots, run the gate

**Files:** none committed.

- [ ] **Step 1: Compare the build with the drawing**, in dark and in light, in both layouts.
  - **Set-up.** Frame `ticket-details-modal-v6.html` in the companion frame. Stub the app with the drawing's ticket: RIDGE-5301, Ridgeline, "Timesheet export drops the last day of the month", In Progress, Mark Jansen, High, 8h estimate with 1h 30m left, and the drawing's description HTML verbatim, copied from its `.m-rich`.
  - **Method.** Read computed styles from both sides with a throwaway spec, and report each value with the drawing's number beside the build's.
  - **Values to compare:**
    - the sheet's width (680/920), radius, border and shadow; the max height
    - the header's padding (16/20/14) and border
    - the id row: font size 12, weight, tracking .16em, colour; the dot size; the key's font and size 13; the "Open in Jira" colour, size 13 and gap 6; the icon at 14
    - the title: 18px, bold, tracking −.02em, top margin 8
    - the scroll area's padding (4/20/18)
    - the details row: its grid, gap 18, padding 14, border. dt: 11.5px, tracking .14em, margin 4. dd: 14px
    - the status chip: padding 2/8, radius 4, 13px bold, background
    - the avatar: 22px, 10px text, both colours per theme, for hue 300 (the drawing's Mark Jansen) against the hashed hue of the stub's account id; report the hue difference as data, not as a defect
    - the toggle: its place in A (the right end of the row) and B (`top: -6px; right: -8px` of the aside), size 34, icon 18; the tooltip below and end-anchored
    - B: the 260px aside, its border-left, padding 16/18, and stack gap 16
    - the section padding 16; the heading 11.5px and margin 8
    - the rich text: 14.5px, line-height 1.55, max-width 72ch; p margin 10; list padding 22; link colour; code background, padding and radius 3; pre padding 10/12, radius 4, background
  - **Forced differences for the owner:**
    - the estimate is #27's 9px dialog bar with its line and legend, not the drawing's 6px two-part `.m-bar` (the ticket says so)
    - there is no Comments section (#34)
    - the status chip is `rounded-sm` (4px), which equals the drawing's `--r-sm`; confirm it
    - the dialog is a native `<dialog>` with the app's scrim, not the drawing's `.m-overlay` at 0.6/0.25
  - **What no drawing shows, settled by the builder's calls:** loading, failure with Retry, "No description.", "—" for a missing reporter or priority, the plain-text fallback, and the "show details" tooltip on keys.
- [ ] **Step 2: Screenshots, light and dark.** Use a throwaway spec against the e2e app, mounted as in Task 11. Set the theme as `theme.spec.ts` does. Write `/scratch/shots-14/{a,b,a-tooltip,loading,failure}-{dark,light}.png`. Delete the spec and commit no image. The PR attaches them with `.claude/tools/pr-attach.sh`.
- [ ] **Step 3: The full gate.** Run `make verify && make test-e2e`. Both must be green in Firefox and Chromium. Paste the tail of each into the report.
- [ ] **Step 4: Settle OPEN QUESTION 1 with the owner.** On the dev stack (port from `.env`, 8091), the owner opens one real ticket whose description holds a screenshot. Record the `src` the proxy received, from the server log line or the network panel. If it matches none of Task 4's patterns, report it and stop before the PR. Tests still never contact Jira; this is the owner's manual look.
- [ ] **Step 5: Tick the acceptance criteria** on #14 that these runs prove. Leave the screenshots criterion for the PR. The PR body notes the two `docs/openapi.json` entries owed once #80 is in, and both open questions.
