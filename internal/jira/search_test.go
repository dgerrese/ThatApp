package jira_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestSearchAssignedSendsBoundedJQLAndNamedFields(t *testing.T) {
	var got struct {
		JQL        string   `json:"jql"`
		Fields     []string `json:"fields"`
		MaxResults int      `json:"maxResults"`
	}
	var gotMethod, gotPath string

	client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		gotMethod, gotPath = r.Method, r.URL.Path
		body, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(body, &got)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"issues":[]}`))
	})

	if _, err := client.SearchAssigned(context.Background()); err != nil {
		t.Fatalf("SearchAssigned: %v", err)
	}

	if gotMethod != http.MethodPost {
		t.Errorf("method = %s, want POST", gotMethod)
	}
	if gotPath != "/rest/api/3/search/jql" {
		t.Errorf("path = %s, want /rest/api/3/search/jql", gotPath)
	}
	// Pinned whole rather than by substring: the ORDER BY is what puts the most
	// recently touched work at the top of the Today view, and a Contains check
	// would not notice it disappearing.
	wantJQL := "assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC"
	if got.JQL != wantJQL {
		t.Errorf("jql = %q, want %q", got.JQL, wantJQL)
	}
	// Omitting fields, or naming the wrong ones, makes Jira return ids only and
	// every summary would render blank.
	for _, field := range []string{"summary", "status", "timetracking"} {
		if !slices.Contains(got.Fields, field) {
			t.Errorf("fields = %v, missing %q", got.Fields, field)
		}
	}
	if got.MaxResults <= 0 {
		t.Errorf("maxResults = %d, want a positive page size", got.MaxResults)
	}
}

func TestSearchAssignedReadsTimeTracking(t *testing.T) {
	client := newTestClient(t, func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"issues":[{"key":"A-1","fields":{"summary":"s","status":{"name":"n"},` +
			`"timetracking":{"originalEstimateSeconds":28800,"timeSpentSeconds":16200}}}]}`))
	})
	issues, err := client.SearchAssigned(context.Background())
	if err != nil {
		t.Fatalf("SearchAssigned: %v", err)
	}
	if est := issues[0].OriginalEstimateSeconds; est == nil || *est != 28800 || issues[0].TimeSpentSeconds != 16200 {
		t.Errorf("estimate = %v, spent = %d, want 28800 and 16200", est, issues[0].TimeSpentSeconds)
	}
}

func TestSearchAssignedFollowsNextPageToken(t *testing.T) {
	var tokens []string
	pages := []string{
		`{"issues":[{"key":"ABC-1","fields":{"summary":"first","status":{"name":"In Progress"}}}],"nextPageToken":"page2"}`,
		`{"issues":[{"key":"ABC-2","fields":{"summary":"second","status":{"name":"To Do"}}}],"nextPageToken":"page3"}`,
		// Last page: nextPageToken is absent, which is how Jira signals the end.
		`{"issues":[{"key":"ABC-3","fields":{"summary":"third","status":{"name":"To Do"}}}]}`,
	}
	call := 0

	client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			NextPageToken string `json:"nextPageToken"`
		}
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &body)
		tokens = append(tokens, body.NextPageToken)

		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, pages[call])
		call++
	})

	issues, err := client.SearchAssigned(context.Background())
	if err != nil {
		t.Fatalf("SearchAssigned: %v", err)
	}

	if len(issues) != 3 {
		t.Fatalf("got %d issues, want 3 across three pages", len(issues))
	}
	want := []string{"ABC-1", "ABC-2", "ABC-3"}
	for i, issue := range issues {
		if issue.Key != want[i] {
			t.Errorf("issue[%d].Key = %s, want %s", i, issue.Key, want[i])
		}
	}
	if issues[0].Summary != "first" {
		t.Errorf("summary = %q, want %q", issues[0].Summary, "first")
	}
	if issues[0].Status != "In Progress" {
		t.Errorf("status = %q, want %q", issues[0].Status, "In Progress")
	}

	// First request carries no token; each later one carries the previous response's.
	wantTokens := []string{"", "page2", "page3"}
	for i, tok := range wantTokens {
		if tokens[i] != tok {
			t.Errorf("request %d token = %q, want %q", i, tokens[i], tok)
		}
	}
}

func TestSearchAssignedStopsOnRepeatedToken(t *testing.T) {
	// A server that always returns the same token would page forever. The client
	// must not depend on the server being well behaved.
	client := newTestClient(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"issues":[{"key":"ABC-1","fields":{"summary":"s","status":{"name":"To Do"}}}],"nextPageToken":"same"}`)
	})

	done := make(chan struct{})
	go func() {
		defer close(done)
		if _, err := client.SearchAssigned(context.Background()); err == nil {
			t.Error("SearchAssigned looped on a repeating token without erroring")
		}
	}()

	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("SearchAssigned did not terminate on a repeating nextPageToken")
	}
}

func TestSearchAssignedReturnsEmptyNotNil(t *testing.T) {
	client := newTestClient(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"issues":[]}`)
	})

	issues, err := client.SearchAssigned(context.Background())
	if err != nil {
		t.Fatalf("SearchAssigned: %v", err)
	}
	if issues == nil {
		t.Error("issues is nil; want an empty slice so it encodes as [] not null")
	}
	if len(issues) != 0 {
		t.Errorf("got %d issues, want 0", len(issues))
	}
}

func TestSearchTextSendsAPrefixMatchOnSummary(t *testing.T) {
	var got struct {
		JQL        string   `json:"jql"`
		Fields     []string `json:"fields"`
		MaxResults int      `json:"maxResults"`
	}
	client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		if err := json.NewDecoder(r.Body).Decode(&got); err != nil {
			t.Errorf("decoding the request: %v", err)
		}
		_, _ = w.Write([]byte(`{"issues":[{"key":"SHARED-40","fields":{` +
			`"summary":"Vendor security review","status":{"name":"To Do"},` +
			`"timetracking":{"originalEstimateSeconds":28800,"timeSpentSeconds":16200}}}]}`))
	})

	issues, err := client.SearchText(context.Background(), "security", 10)
	if err != nil {
		t.Fatalf("SearchText: %v", err)
	}
	want := `summary ~ "security*" ORDER BY updated DESC`
	if got.JQL != want {
		t.Errorf("jql = %q, want %q", got.JQL, want)
	}
	if got.MaxResults != 10 {
		t.Errorf("maxResults = %d, want 10", got.MaxResults)
	}
	if !slices.Equal(got.Fields, []string{"summary", "status", "timetracking"}) {
		t.Errorf("fields = %v, want [summary status timetracking]", got.Fields)
	}
	if len(issues) != 1 || issues[0].Key != "SHARED-40" {
		t.Errorf("issues = %v, want one SHARED-40", issues)
	}
	if est := issues[0].OriginalEstimateSeconds; est == nil || *est != 28800 || issues[0].TimeSpentSeconds != 16200 {
		t.Errorf("estimate = %v, spent = %d, want 28800 and 16200", est, issues[0].TimeSpentSeconds)
	}
	if issues[0].Status != "To Do" {
		t.Errorf("Status = %q, want To Do; the picker endpoint was rejected for lacking this",
			issues[0].Status)
	}
}

// A type-ahead that walks a hundred pages is a bug. One page, and a
// nextPageToken in the response is deliberately not followed.
func TestSearchTextDoesNotPage(t *testing.T) {
	calls := 0
	client := newTestClient(t, func(w http.ResponseWriter, _ *http.Request) {
		calls++
		_, _ = w.Write([]byte(`{"issues":[{"key":"A-1","fields":{"summary":"s",` +
			`"status":{"name":"n"}}}],"nextPageToken":"more"}`))
	})

	if _, err := client.SearchText(context.Background(), "security", 10); err != nil {
		t.Fatalf("SearchText: %v", err)
	}

	if calls != 1 {
		t.Errorf("made %d requests, want 1", calls)
	}
}

func TestSearchTextReturnsEmptyNotNil(t *testing.T) {
	client := newTestClient(t, func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"issues":[]}`))
	})

	issues, err := client.SearchText(context.Background(), "nothing", 10)
	if err != nil {
		t.Fatalf("SearchText: %v", err)
	}
	if issues == nil {
		t.Error("SearchText returned nil, want an empty slice")
	}
}

func TestSearchTextEscapesTheQueryIntoTheJQL(t *testing.T) {
	tests := []struct {
		name  string
		query string
		want  string
	}{
		{
			name:  "quotes and backslashes are escaped",
			query: `say "hi"`,
			want:  `summary ~ "say \"hi\"*" ORDER BY updated DESC`,
		},
		{
			// A query already containing a wildcard must not be double-wildcarded:
			// SearchText appends its own trailing `*`, and "secur**" is a 400 from
			// Jira rather than a broader match.
			name:  "a trailing wildcard the user already typed is not doubled",
			query: `secur*`,
			want:  `summary ~ "secur*" ORDER BY updated DESC`,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var got struct {
				JQL string `json:"jql"`
			}
			client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
				if err := json.NewDecoder(r.Body).Decode(&got); err != nil {
					t.Errorf("decoding the request: %v", err)
				}
				_, _ = w.Write([]byte(`{"issues":[]}`))
			})

			if _, err := client.SearchText(context.Background(), tt.query, 10); err != nil {
				t.Fatalf("SearchText: %v", err)
			}

			if got.JQL != tt.want {
				t.Errorf("jql = %q, want %q", got.JQL, tt.want)
			}
		})
	}
}

// A key-shaped query must still go through the summary term alone: `key =
// "..."` is a 400 from Jira, not an empty result, on an instance that does not
// hold the project, and every instance is asked. The exact lookup for a key
// lives in the server, through client.Issue, not here.
func TestSearchTextSendsNoKeyClauseForAKeyShapedQuery(t *testing.T) {
	tests := []struct {
		name  string
		query string
		want  string
	}{
		{
			name:  "a key-shaped query searches the summary alone",
			query: "RIDGE-5140",
			want:  `summary ~ "RIDGE-5140*" ORDER BY updated DESC`,
		},
		{
			name:  "a lowercase key-shaped query searches the summary alone",
			query: "ridge-5140",
			want:  `summary ~ "ridge-5140*" ORDER BY updated DESC`,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var got struct {
				JQL string `json:"jql"`
			}
			client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
				if err := json.NewDecoder(r.Body).Decode(&got); err != nil {
					t.Errorf("decoding the request: %v", err)
				}
				_, _ = w.Write([]byte(`{"issues":[]}`))
			})

			if _, err := client.SearchText(context.Background(), tt.query, 10); err != nil {
				t.Fatalf("SearchText: %v", err)
			}

			if strings.Contains(got.JQL, "key") {
				t.Errorf("jql = %q, must not contain a key clause", got.JQL)
			}
			if got.JQL != tt.want {
				t.Errorf("jql = %q, want %q", got.JQL, tt.want)
			}
		})
	}
}
