package jira_test

import (
	"context"
	"errors"
	"net/http"
	"testing"

	"github.com/dgerrese/ThatApp/internal/jira"
)

func TestIssueDetails(t *testing.T) {
	const full = `{"key":"NW-812","fields":{"summary":"Fix it","status":{"name":"In Progress"},
		"timetracking":{"originalEstimateSeconds":28800,"timeSpentSeconds":3600},
		"reporter":{"accountId":"5b10ac","displayName":"Mark Jansen"},"priority":{"name":"High"}},
		"renderedFields":{"description":"<p>Hi</p>"}}`

	tests := []struct {
		name     string
		status   int
		body     string
		wantErr  error
		wantDesc string
		wantRep  *jira.Person
		wantPrio string
		wantCore bool
	}{
		{"a full issue", 200, full, nil, "<p>Hi</p>", &jira.Person{AccountID: "5b10ac", DisplayName: "Mark Jansen"}, "High", true},
		{"a null description", 200, `{"key":"NW-812","fields":{},"renderedFields":{"description":null}}`, nil, "", nil, "", false},
		{"no renderedFields", 200, `{"key":"NW-812","fields":{}}`, nil, "", nil, "", false},
		{"no reporter and no priority", 200, `{"key":"NW-812","fields":{"reporter":null,"priority":null},"renderedFields":{}}`, nil, "", nil, "", false},
		{"an unknown key", 404, `{}`, jira.ErrNotFound, "", nil, "", false},
		{"a permission error", 403, `{}`, jira.ErrForbidden, "", nil, "", false},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var gotPath, gotFields, gotExpand string
			client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
				gotPath, gotFields, gotExpand = r.URL.Path, r.URL.Query().Get("fields"), r.URL.Query().Get("expand")
				w.WriteHeader(tc.status)
				_, _ = w.Write([]byte(tc.body))
			})

			got, err := client.IssueDetails(context.Background(), "NW-812")

			if gotPath != "/rest/api/3/issue/NW-812" {
				t.Errorf("path = %q", gotPath)
			}
			if want := "summary,status,timetracking,reporter,priority,description"; gotFields != want {
				t.Errorf("fields = %q, want %q", gotFields, want)
			}
			if gotExpand != "renderedFields" {
				t.Errorf("expand = %q", gotExpand)
			}
			if tc.wantErr != nil {
				if !errors.Is(err, tc.wantErr) {
					t.Fatalf("err = %v, want %v", err, tc.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("IssueDetails: %v", err)
			}
			if got.DescriptionHTML != tc.wantDesc {
				t.Errorf("description = %q, want %q", got.DescriptionHTML, tc.wantDesc)
			}
			if got.Priority != tc.wantPrio {
				t.Errorf("priority = %q, want %q", got.Priority, tc.wantPrio)
			}
			if (got.Reporter == nil) != (tc.wantRep == nil) || (tc.wantRep != nil && *got.Reporter != *tc.wantRep) {
				t.Errorf("reporter = %+v, want %+v", got.Reporter, tc.wantRep)
			}
			if tc.wantCore {
				if got.Key != "NW-812" || got.Summary != "Fix it" || got.Status != "In Progress" {
					t.Errorf("issue = %+v", got.Issue)
				}
				if got.OriginalEstimateSeconds == nil || *got.OriginalEstimateSeconds != 28800 || got.TimeSpentSeconds != 3600 {
					t.Errorf("time tracking = %v / %d", got.OriginalEstimateSeconds, got.TimeSpentSeconds)
				}
			}
		})
	}
}
