package server

import (
	"net/http"

	"github.com/dgerrese/ThatApp/internal/store"
)

type estimateDTO struct {
	InstanceID       int64  `json:"instanceId"`
	IssueKey         string `json:"issueKey"`
	EstimateSeconds  *int   `json:"estimateSeconds"`
	InJiraSeconds    int    `json:"inJiraSeconds"`
	NotPushedSeconds int    `json:"notPushedSeconds"`
}

type ticketKey struct {
	instanceID int64
	issueKey   string
}

// ticketEstimates gives every ticket Jira has been read for: the cached time
// spent less what the local entries have since changed, and the local time Jira
// does not hold yet. Only the cached figure is stale: a dirty or deleted entry
// still counts its old pushedSeconds in it.
func ticketEstimates(cached []store.CachedIssue, entries []store.Entry) []estimateDTO {
	stale := map[ticketKey]int{}
	notPushed := map[ticketKey]int{}
	for _, e := range entries {
		k := ticketKey{e.InstanceID, e.IssueKey}
		switch pushStateOf(e) {
		case "unpushed":
			notPushed[k] += e.Seconds
		case "dirty":
			stale[k] += e.PushedSeconds
			notPushed[k] += e.Seconds
		case "deleted":
			stale[k] += e.PushedSeconds
		}
	}

	out := []estimateDTO{}
	for _, c := range cached {
		if c.TimeSpentSeconds == nil {
			continue
		}
		k := ticketKey{c.InstanceID, c.IssueKey}
		out = append(out, estimateDTO{
			InstanceID:       c.InstanceID,
			IssueKey:         c.IssueKey,
			EstimateSeconds:  c.OriginalEstimateSeconds,
			InJiraSeconds:    max(0, *c.TimeSpentSeconds-stale[k]),
			NotPushedSeconds: notPushed[k],
		})
	}

	return out
}

func (s *Server) handleGetEstimates(w http.ResponseWriter, r *http.Request) {
	cached, err := s.db.CachedIssues(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "store_failed", "could not read the issue cache")
		return
	}

	// ponytail: reads every entry per request; add a per-issue sum query if the table outgrows a single user's years.
	entries, err := s.db.EntriesForDay(r.Context(), "0001-01-01", "9999-12-31")
	if err != nil {
		writeError(w, http.StatusInternalServerError, "store_failed", "could not read the logged time")
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"estimates": ticketEstimates(cached, entries)})
}
