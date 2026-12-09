package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/dgerrese/ThatApp/internal/store"
)

func TestGetIssueDetails(t *testing.T) {
	const full = `{"key":"NW-812","fields":{"summary":"Fix the thing","status":{"name":"In Progress"},` +
		`"timetracking":{"originalEstimateSeconds":28800,"timeSpentSeconds":3600},` +
		`"reporter":{"accountId":"5b10ac","displayName":"Mark Jansen"},"priority":{"name":"High"}},` +
		`"renderedFields":{"description":"<p>Hi</p>"}}`
	const bare = `{"key":"NW-812","fields":{"summary":"Fix the thing","status":{"name":"To Do"},` +
		`"timetracking":{"originalEstimateSeconds":28800,"timeSpentSeconds":3600},` +
		`"reporter":null,"priority":null},"renderedFields":{"description":null}}`

	tests := []struct {
		name       string
		site       string
		jiraStatus int
		jiraBody   string
		wantStatus int
		wantCode   string
		want       map[string]any
	}{
		{
			name: "full", site: "https://x.atlassian.net", jiraStatus: 200, jiraBody: full, wantStatus: 200,
			want: map[string]any{
				"instanceId": float64(1), "issueKey": "NW-812", "summary": "Fix the thing", "status": "In Progress",
				"priority": "High", "reporter": map[string]any{"accountId": "5b10ac", "displayName": "Mark Jansen"},
				"descriptionHtml": "<p>Hi</p>", "siteUrl": "https://x.atlassian.net",
				"url": "https://x.atlassian.net/browse/NW-812",
			},
		},
		{
			name: "no reporter, no priority, null description", site: "https://x.atlassian.net",
			jiraStatus: 200, jiraBody: bare, wantStatus: 200,
			want: map[string]any{
				"instanceId": float64(1), "issueKey": "NW-812", "summary": "Fix the thing", "status": "To Do",
				"priority": "", "reporter": nil, "descriptionHtml": "", "siteUrl": "https://x.atlassian.net",
				"url": "https://x.atlassian.net/browse/NW-812",
			},
		},
		{
			name: "no site URL", site: "", jiraStatus: 200, jiraBody: bare, wantStatus: 200,
			want: map[string]any{
				"instanceId": float64(1), "issueKey": "NW-812", "summary": "Fix the thing", "status": "To Do",
				"priority": "", "reporter": nil, "descriptionHtml": "", "siteUrl": "", "url": "",
			},
		},
		{name: "unknown key", jiraStatus: 404, wantStatus: 404, wantCode: "issue_not_found"},
		{name: "forbidden", jiraStatus: 403, wantStatus: 403, wantCode: "permission_denied"},
		{name: "Jira 500", jiraStatus: 500, wantStatus: 502, wantCode: "instance_unreachable"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			srv, db, sealer := newServerWithStore(t)
			jira := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/rest/api/3/issue/NW-812" {
					t.Errorf("unexpected path %q", r.URL.Path)
				}
				w.WriteHeader(tc.jiraStatus)
				_, _ = w.Write([]byte(tc.jiraBody))
			}))
			t.Cleanup(jira.Close)
			inst := seedInstance(t, db, sealer, "Ridgeline", tc.site, jira.URL)

			rec := httptest.NewRecorder()
			srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/issues/1/NW-812", nil))

			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d; body %s", rec.Code, tc.wantStatus, rec.Body)
			}
			var got map[string]any
			if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
				t.Fatalf("decoding %s: %v", rec.Body, err)
			}
			if tc.wantCode != "" {
				if got["code"] != tc.wantCode {
					t.Errorf("code = %v, want %s", got["code"], tc.wantCode)
				}
				return
			}
			if len(got) != len(tc.want) {
				t.Errorf("body = %v, want %v", got, tc.want)
			}
			for k, v := range tc.want {
				gotV, ok := got[k]
				if !ok || !jsonEqual(gotV, v) {
					t.Errorf("%s = %v, want %v", k, gotV, v)
				}
			}
			if tc.name == "full" {
				if est, spent := cachedFiguresOf(t, db, inst.ID, "NW-812"); est != 28800 || spent != 3600 {
					t.Errorf("cached estimate/spent = %d/%d, want 28800/3600", est, spent)
				}
			}
		})
	}
}

func jsonEqual(a, b any) bool {
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)

	return string(x) == string(y)
}

func TestGetIssueDetailsRefusals(t *testing.T) {
	srv, _, _ := newServerWithStore(t)

	for _, tc := range []struct {
		name, path, code string
		status           int
	}{
		{"unknown instance", "/api/issues/9/NW-1", "instance_not_found", 404},
		{"non-numeric id", "/api/issues/abc/NW-1", "not_found", 404},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, tc.path, nil))

			var got errorBody
			_ = json.Unmarshal(rec.Body.Bytes(), &got)
			if rec.Code != tc.status || got.Code != tc.code {
				t.Errorf("got %d %q, want %d %q", rec.Code, got.Code, tc.status, tc.code)
			}
		})
	}

	t.Run("search still reaches the search handler", func(t *testing.T) {
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/issues/search?q=x", nil))

		var got errorBody
		_ = json.Unmarshal(rec.Body.Bytes(), &got)
		if got.Code == "instance_not_found" || got.Code == "not_found" {
			t.Errorf("search answered %q; the details route swallowed it", got.Code)
		}
	})
}

// Jira is the source of truth: a ticket that lost its estimate clears the
// cached one rather than keeping a stale figure.
func TestGetIssueDetailsClearsAStaleCachedEstimate(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	jira := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"key":"NW-812","fields":{"summary":"S","status":{"name":"To Do"}},"renderedFields":{}}`))
	}))
	t.Cleanup(jira.Close)
	inst := seedInstance(t, db, sealer, "Ridgeline", "https://x.atlassian.net", jira.URL)

	stale, spent := 28800, 3600
	if err := db.CacheIssues(t.Context(), []store.CachedIssue{{
		InstanceID: inst.ID, IssueKey: "NW-812", Summary: "S",
		OriginalEstimateSeconds: &stale, TimeSpentSeconds: &spent,
	}}); err != nil {
		t.Fatalf("seeding the cache: %v", err)
	}

	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/issues/1/NW-812", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body %s", rec.Code, rec.Body)
	}

	cached, err := db.CachedIssues(t.Context())
	if err != nil || len(cached) != 1 {
		t.Fatalf("cached = %+v, err %v", cached, err)
	}
	if c := cached[0]; c.OriginalEstimateSeconds != nil || c.TimeSpentSeconds == nil || *c.TimeSpentSeconds != 0 {
		t.Errorf("cached estimate/spent = %v/%v, want nil/0", c.OriginalEstimateSeconds, c.TimeSpentSeconds)
	}
}
