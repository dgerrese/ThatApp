package server

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/dgerrese/ThatApp/internal/store"
)

func TestTicketEstimates(t *testing.T) {
	pushedAt := time.Date(2026, 9, 9, 10, 0, 0, 0, time.UTC)
	later := pushedAt.Add(time.Hour)
	unpushed := store.Entry{InstanceID: 1, IssueKey: "NW-1", Seconds: 1800, UpdatedAt: pushedAt}
	clean := store.Entry{
		InstanceID: 1, IssueKey: "NW-1", Seconds: 3600, WorklogID: "1",
		PushedSeconds: 3600, PushedAt: &pushedAt, UpdatedAt: pushedAt,
	}
	dirty := store.Entry{
		InstanceID: 1, IssueKey: "NW-1", Seconds: 2700, WorklogID: "2",
		PushedSeconds: 1800, PushedAt: &pushedAt, UpdatedAt: later,
	}
	midPush := dirty
	midPush.PushedAt = nil
	pendingDelete := store.Entry{
		InstanceID: 1, IssueKey: "NW-1", Seconds: 1800, WorklogID: "3",
		PushedSeconds: 1800, PushedAt: &pushedAt, UpdatedAt: pushedAt, DeletedAt: &later,
	}
	stale := dirty
	stale.PushedSeconds = 20000
	otherInstance := unpushed
	otherInstance.InstanceID = 2
	otherKey := unpushed
	otherKey.IssueKey = "NW-2"

	tests := []struct {
		name              string
		entries           []store.Entry
		inJira, notPushed int
	}{
		{"no entries", nil, 10800, 0},
		{"unpushed", []store.Entry{unpushed}, 10800, 1800},
		{"clean", []store.Entry{clean}, 10800, 0},
		{"dirty", []store.Entry{dirty}, 9000, 2700},
		{"worklog without pushed_at", []store.Entry{midPush}, 9000, 2700},
		{"pending delete", []store.Entry{pendingDelete}, 9000, 0},
		{"mix", []store.Entry{unpushed, clean, dirty, pendingDelete}, 7200, 4500},
		{"stale cache never goes negative", []store.Entry{stale}, 0, 2700},
		{"other ticket and instance", []store.Entry{otherInstance, otherKey}, 10800, 0},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			est, spent := 28800, 10800
			got := ticketEstimates([]store.CachedIssue{{
				InstanceID: 1, IssueKey: "NW-1",
				OriginalEstimateSeconds: &est, TimeSpentSeconds: &spent,
			}}, tc.entries)
			if len(got) != 1 {
				t.Fatalf("got %d items, want 1", len(got))
			}
			if got[0].InJiraSeconds != tc.inJira || got[0].NotPushedSeconds != tc.notPushed {
				t.Fatalf("got in Jira %d, not pushed %d; want %d, %d",
					got[0].InJiraSeconds, got[0].NotPushedSeconds, tc.inJira, tc.notPushed)
			}
		})
	}

	t.Run("never-read row is absent", func(t *testing.T) {
		est := 100
		got := ticketEstimates([]store.CachedIssue{
			{InstanceID: 1, IssueKey: "NW-1", OriginalEstimateSeconds: &est},
		}, nil)
		if len(got) != 0 {
			t.Fatalf("got %d items, want 0", len(got))
		}
	})

	t.Run("read row without an estimate keeps a nil estimate", func(t *testing.T) {
		spent := 60
		got := ticketEstimates([]store.CachedIssue{
			{InstanceID: 1, IssueKey: "NW-1", TimeSpentSeconds: &spent},
		}, nil)
		if len(got) != 1 || got[0].EstimateSeconds != nil {
			t.Fatalf("got %+v, want one item with nil estimate", got)
		}
	})
}

func TestGetEstimates(t *testing.T) {
	srv, db, inst := serverInZone(t, "UTC", time.Date(2026, 9, 9, 12, 0, 0, 0, time.UTC))

	get := func() string {
		rec := callWeek(t, srv, "/api/estimates")
		if rec.Code != http.StatusOK {
			t.Fatalf("got %d, want 200", rec.Code)
		}

		return strings.TrimSpace(rec.Body.String())
	}

	if body := get(); body != `{"estimates":[]}` {
		t.Fatalf("empty cache: got %s", body)
	}

	spent, est := 16200, 28800
	cacheSummaries(t, db,
		store.CachedIssue{InstanceID: inst.ID, IssueKey: "NW-812", TimeSpentSeconds: &spent, OriginalEstimateSeconds: &est},
		store.CachedIssue{InstanceID: inst.ID, IssueKey: "NW-9", TimeSpentSeconds: &spent})
	seedEntry(t, db, store.EntryInput{
		InstanceID: inst.ID, IssueKey: "NW-812", Day: "2026-09-09",
		StartedAt: time.Date(2026, 9, 9, 9, 0, 0, 0, time.UTC), Seconds: 1800,
	})

	var got struct {
		Estimates []map[string]any `json:"estimates"`
	}
	if err := json.Unmarshal([]byte(get()), &got); err != nil {
		t.Fatal(err)
	}
	if len(got.Estimates) != 2 {
		t.Fatalf("got %d items, want 2", len(got.Estimates))
	}
	first, second := got.Estimates[0], got.Estimates[1]
	if first["issueKey"] != "NW-812" || first["estimateSeconds"] != float64(28800) ||
		first["inJiraSeconds"] != float64(16200) || first["notPushedSeconds"] != float64(1800) ||
		first["instanceId"] != float64(inst.ID) {
		t.Fatalf("first item: %v", first)
	}
	if v, ok := second["estimateSeconds"]; !ok || v != nil {
		t.Fatalf("second item estimateSeconds: want present null, got %v", second)
	}
}
