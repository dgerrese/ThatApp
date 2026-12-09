package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestGetIssueComments(t *testing.T) {
	const one = `{"id":"10013","author":{"accountId":"5b10ac","displayName":"Sanne de Vries"},` +
		`"created":"2026-12-09T12:05:00.000+0100","renderedBody":"<p>Reproduced</p>"}`
	const noAuthor = `{"id":"10012","author":null,"created":"2026-12-08T09:00:00.000+0000"}`

	tests := []struct {
		name       string
		query      string
		jiraStatus int
		jiraBody   string
		wantStart  string // startAt Jira must receive; "" means Jira is never called
		wantStatus int
		wantCode   string
		check      func(t *testing.T, got map[string]any)
	}{
		{
			name: "first page", jiraStatus: 200, wantStart: "0", wantStatus: 200,
			jiraBody: `{"startAt":0,"total":14,"comments":[` + one + `]}`,
			check: func(t *testing.T, got map[string]any) {
				want := `{"comments":[{"author":{"accountId":"5b10ac","displayName":"Sanne de Vries"},` +
					`"bodyHtml":"<p>Reproduced</p>","created":"2026-12-09T11:05:00Z","id":"10013"}],"startAt":0,"total":14}`
				var wantBody any
				_ = json.Unmarshal([]byte(want), &wantBody)
				if !jsonEqual(got, wantBody) {
					t.Errorf("body = %v, want %v", got, wantBody)
				}
			},
		},
		{
			name: "paging", query: "?startAt=10", jiraStatus: 200, wantStart: "10", wantStatus: 200,
			jiraBody: `{"startAt":10,"total":14,"comments":[` + one + `]}`,
			check: func(t *testing.T, got map[string]any) {
				if c, ok := got["comments"].([]any); got["startAt"] != float64(10) || got["total"] != float64(14) || !ok || len(c) != 1 {
					t.Errorf("body = %v", got)
				}
			},
		},
		{
			name: "no comments", jiraStatus: 200, wantStart: "0", wantStatus: 200,
			jiraBody: `{"startAt":0,"total":0,"comments":[]}`,
			check: func(t *testing.T, got map[string]any) {
				if c, ok := got["comments"].([]any); !ok || len(c) != 0 {
					t.Errorf("comments = %#v, want []", got["comments"])
				}
			},
		},
		{
			name: "null author", jiraStatus: 200, wantStart: "0", wantStatus: 200,
			jiraBody: `{"startAt":0,"total":1,"comments":[` + noAuthor + `]}`,
			check: func(t *testing.T, got map[string]any) {
				list, _ := got["comments"].([]any)
				if len(list) != 1 {
					t.Fatalf("comments = %v, want one", got["comments"])
				}
				if c, ok := list[0].(map[string]any); !ok || c["author"] != nil {
					t.Errorf("author = %v, want null", list[0])
				}
			},
		},
		{
			name: "empty startAt", query: "?startAt=", jiraStatus: 200, wantStart: "0", wantStatus: 200,
			jiraBody: `{"startAt":0,"total":0,"comments":[]}`,
		},
		{name: "startAt -1", query: "?startAt=-1", wantStatus: 400, wantCode: "invalid_request"},
		{name: "startAt +5", query: "?startAt=%2B5", wantStatus: 400, wantCode: "invalid_request"},
		{name: "startAt x", query: "?startAt=x", wantStatus: 400, wantCode: "invalid_request"},
		{name: "startAt overflow", query: "?startAt=99999999999999999999", wantStatus: 400, wantCode: "invalid_request"},
		{name: "unknown key or no permission", jiraStatus: 404, wantStart: "0", wantStatus: 404, wantCode: "issue_not_found"},
		{name: "forbidden", jiraStatus: 403, wantStart: "0", wantStatus: 403, wantCode: "permission_denied"},
		{name: "Jira 500", jiraStatus: 500, wantStart: "0", wantStatus: 502, wantCode: "instance_unreachable"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			srv, db, sealer := newServerWithStore(t)
			calls, gotStart := 0, ""
			jira := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls++
				gotStart = r.URL.Query().Get("startAt")
				if r.URL.Path != "/rest/api/3/issue/NW-812/comment" {
					t.Errorf("unexpected path %q", r.URL.Path)
				}
				w.WriteHeader(tc.jiraStatus)
				_, _ = w.Write([]byte(tc.jiraBody))
			}))
			t.Cleanup(jira.Close)
			seedInstance(t, db, sealer, "Ridgeline", "https://x.atlassian.net", jira.URL)

			rec := httptest.NewRecorder()
			srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/issues/1/NW-812/comments"+tc.query, nil))

			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d; body %s", rec.Code, tc.wantStatus, rec.Body)
			}
			if tc.wantStart == "" {
				if calls != 0 {
					t.Errorf("Jira called %d times, want 0", calls)
				}
			} else if gotStart != tc.wantStart {
				t.Errorf("Jira startAt = %q, want %q", gotStart, tc.wantStart)
			}
			var got map[string]any
			if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
				t.Fatalf("decoding %s: %v", rec.Body, err)
			}
			if tc.wantCode != "" && got["code"] != tc.wantCode {
				t.Errorf("code = %v, want %s", got["code"], tc.wantCode)
			}
			if tc.check != nil {
				tc.check(t, got)
			}
		})
	}
}

func TestGetIssueCommentsRefusals(t *testing.T) {
	srv, _, _ := newServerWithStore(t)

	for _, tc := range []struct {
		name, path, code string
		status           int
	}{
		{"unknown instance", "/api/issues/9/NW-1/comments", "instance_not_found", 404},
		{"bad startAt on unknown instance", "/api/issues/9/NW-1/comments?startAt=x", "instance_not_found", 404},
		{"non-numeric id", "/api/issues/abc/NW-812/comments", "not_found", 404},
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
}

func TestGetIssueCommentsEscapesTheKey(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	gotPath := ""
	jira := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.EscapedPath()
		_, _ = w.Write([]byte(`{"startAt":0,"total":0,"comments":[]}`))
	}))
	t.Cleanup(jira.Close)
	seedInstance(t, db, sealer, "Ridgeline", "https://x.atlassian.net", jira.URL)

	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/issues/1/A%2FB%25/comments", nil))

	if rec.Code != 200 {
		t.Fatalf("status = %d; body %s", rec.Code, rec.Body)
	}
	if want := "/rest/api/3/issue/A%2FB%25/comment"; gotPath != want {
		t.Errorf("Jira path = %q, want %q", gotPath, want)
	}
}
