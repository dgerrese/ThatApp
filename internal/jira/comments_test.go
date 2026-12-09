package jira_test

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/dgerrese/ThatApp/internal/jira"
)

func TestComments(t *testing.T) {
	const first = `{"id":"10013","author":{"accountId":"5b10ac","displayName":"Sanne de Vries"},` +
		`"created":"2026-12-09T12:05:00.000+0100","renderedBody":"<p>Reproduced</p>"}`
	const second = `{"id":"10012","author":{"accountId":"5b10ad","displayName":"Mark"},` +
		`"created":"2026-12-08T09:00:00.000+0000","renderedBody":"<p>Older</p>"}`

	tests := []struct {
		name       string
		startAt    int
		status     int
		body       string
		wantTotal  int
		wantIDs    []string
		wantErr    error
		wantAnyErr bool
		check      func(t *testing.T, p *jira.CommentPage)
	}{
		{
			name: "first page", status: 200, wantTotal: 14, wantIDs: []string{"10013", "10012"},
			body: `{"startAt":0,"maxResults":10,"total":14,"comments":[` + first + `,` + second + `]}`,
			check: func(t *testing.T, p *jira.CommentPage) {
				c := p.Comments[0]
				if c.Author == nil || c.Author.AccountID != "5b10ac" || c.Author.DisplayName != "Sanne de Vries" {
					t.Errorf("author = %+v", c.Author)
				}
				if want := time.Date(2026, 12, 9, 11, 5, 0, 0, time.UTC); !c.Created.Equal(want) {
					t.Errorf("created = %v, want %v", c.Created, want)
				}
				if c.BodyHTML != "<p>Reproduced</p>" {
					t.Errorf("body = %q", c.BodyHTML)
				}
			},
		},
		{
			name: "later page", startAt: 10, status: 200, wantTotal: 14, wantIDs: []string{"10012"},
			body: `{"startAt":10,"maxResults":10,"total":14,"comments":[` + second + `]}`,
			check: func(t *testing.T, p *jira.CommentPage) {
				if p.StartAt != 10 {
					t.Errorf("StartAt = %d, want 10", p.StartAt)
				}
			},
		},
		{
			name: "no comments", status: 200, wantTotal: 0, wantIDs: []string{},
			body: `{"startAt":0,"maxResults":10,"total":0,"comments":[]}`,
			check: func(t *testing.T, p *jira.CommentPage) {
				if p.Comments == nil {
					t.Error("Comments is nil, want empty")
				}
			},
		},
		{
			name: "null author, no renderedBody", status: 200, wantTotal: 1, wantIDs: []string{"7"},
			body: `{"startAt":0,"total":1,"comments":[{"id":"7","author":null,"created":"2026-12-09T12:05:00.000+0100"}]}`,
			check: func(t *testing.T, p *jira.CommentPage) {
				if p.Comments[0].Author != nil || p.Comments[0].BodyHTML != "" {
					t.Errorf("got %+v", p.Comments[0])
				}
			},
		},
		{
			name: "unparsable created", status: 200, wantAnyErr: true,
			body: `{"startAt":0,"total":1,"comments":[{"id":"7","created":"yesterday"}]}`,
		},
		{name: "no permission (404)", status: 404, wantErr: jira.ErrNotFound},
		{name: "permission error (403)", status: 403, wantErr: jira.ErrForbidden},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
				q := r.URL.Query()
				if r.URL.Path != "/rest/api/3/issue/NW-812/comment" {
					t.Errorf("path = %q", r.URL.Path)
				}
				for k, v := range map[string]string{
					"orderBy": "-created", "maxResults": "10", "expand": "renderedBody",
					"startAt": map[int]string{0: "0", 10: "10"}[tc.startAt],
				} {
					if q.Get(k) != v {
						t.Errorf("query %s = %q, want %q", k, q.Get(k), v)
					}
				}
				w.WriteHeader(tc.status)
				_, _ = w.Write([]byte(tc.body))
			})

			page, err := client.Comments(context.Background(), "NW-812", tc.startAt)
			if tc.wantErr != nil || tc.wantAnyErr {
				if err == nil {
					t.Fatal("want an error")
				}
				if tc.wantErr != nil && !errors.Is(err, tc.wantErr) {
					t.Errorf("err = %v, want %v", err, tc.wantErr)
				}
				if tc.wantAnyErr && (errors.Is(err, jira.ErrNotFound) || errors.Is(err, jira.ErrForbidden)) {
					t.Errorf("err = %v, want neither not-found nor forbidden", err)
				}
				return
			}
			if err != nil {
				t.Fatalf("Comments: %v", err)
			}
			if page.Total != tc.wantTotal {
				t.Errorf("Total = %d, want %d", page.Total, tc.wantTotal)
			}
			var ids []string
			for _, c := range page.Comments {
				ids = append(ids, c.ID)
			}
			if len(ids) != len(tc.wantIDs) {
				t.Fatalf("ids = %v, want %v", ids, tc.wantIDs)
			}
			for i := range ids {
				if ids[i] != tc.wantIDs[i] {
					t.Errorf("ids = %v, want %v", ids, tc.wantIDs)
				}
			}
			if tc.check != nil {
				tc.check(t, page)
			}
		})
	}
}
