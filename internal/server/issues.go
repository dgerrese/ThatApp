package server

import (
	"context"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/dgerrese/ThatApp/internal/jira"
	"github.com/dgerrese/ThatApp/internal/store"
)

// issueFetchTimeout bounds one instance's fetch. jira.Client allows itself 30s
// per call, which is too long here: the response waits on every instance, so a
// single stalled site would hold the whole list open. Bounding each instance
// separately means a stalled one reports its own error while the rest render.
const issueFetchTimeout = 15 * time.Second

// issueDTO is one issue as the Today view needs it. The URL is built here rather
// than in the browser because the site URL is server-side state, and a migrated
// row has none — which the empty string carries without the client having to
// know why.
type issueDTO struct {
	Key     string `json:"key"`
	Summary string `json:"summary"`
	Status  string `json:"status"`
	URL     string `json:"url"`
}

// instanceIssuesDTO groups one instance's issues, or the reason it has none.
// Error is nil on success; Issues is never nil, so the view can iterate it
// without a null check.
type instanceIssuesDTO struct {
	ID         int64      `json:"id"`
	Name       string     `json:"name"`
	ColourSlot int        `json:"colourSlot"`
	ColourHue  *int       `json:"colourHue,omitempty"`
	Issues     []issueDTO `json:"issues"`
	Error      *errorBody `json:"error"`
}

type issuesResponseDTO struct {
	Instances []instanceIssuesDTO `json:"instances"`
}

// handleListIssues answers with every configured instance's assigned issues,
// fetched concurrently. It returns 200 whenever the instance list itself could be
// read: one unreachable Jira site is data about that instance, not a failure of
// this request.
func (s *Server) handleListIssues(w http.ResponseWriter, r *http.Request) {
	instances, err := s.db.Instances(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "store_failed", "could not read the stored instances")
		return
	}

	// fanOutInstances is why every goroutine returns nil rather than an error:
	// see its comment for the reasoning.
	groups := fanOutInstances(r.Context(), instances, issueFetchTimeout, s.issuesForInstance)

	writeJSON(w, http.StatusOK, issuesResponseDTO{Instances: groups})
}

// issuesForInstance fetches one instance's assigned issues. It never returns an
// error: a per-instance failure is part of the response, and returning one would
// cancel every sibling through the errgroup's context.
func (s *Server) issuesForInstance(ctx context.Context, inst store.Instance) instanceIssuesDTO {
	group := instanceIssuesDTO{ID: inst.ID, Name: inst.Name, ColourSlot: inst.ColourSlot, ColourHue: inst.ColourHue, Issues: []issueDTO{}}

	client, err := s.clients.forInstance(ctx, &inst)
	if err != nil {
		group.Error = instanceErrorBody(err)
		return group
	}

	issues, err := client.SearchAssigned(ctx)
	if err != nil {
		group.Error = instanceErrorBody(err)
		return group
	}

	s.cacheIssues(ctx, inst.ID, issues)

	for _, issue := range issues {
		group.Issues = append(group.Issues, issueDTO{
			Key:     issue.Key,
			Summary: issue.Summary,
			Status:  issue.Status,
			URL:     browseURL(inst.SiteURL, issue.Key),
		})
	}

	return group
}

// cacheIssues remembers the summaries a Jira read returned, so the week can name
// an issue without asking Jira. A failure is logged and swallowed: the caller's
// response is already good without the cache.
//
// ponytail: a push and an issue read running at the same time can count the push
// twice or not at all, because the read's time spent and the push's adjustment
// land in either order; the next read of the issue corrects it. Upgrade path: a
// per-issue lock around read-then-write, or stamping the figure with the read's
// time and dropping adjustments older than it.
func (s *Server) cacheIssues(ctx context.Context, instanceID int64, issues []jira.Issue) {
	cached := make([]store.CachedIssue, 0, len(issues))
	for _, issue := range issues {
		spent := issue.TimeSpentSeconds
		cached = append(cached, store.CachedIssue{
			InstanceID: instanceID, IssueKey: issue.Key, Summary: issue.Summary,
			OriginalEstimateSeconds: issue.OriginalEstimateSeconds, TimeSpentSeconds: &spent,
		})
	}

	if err := s.db.CacheIssues(ctx, cached); err != nil {
		log.Printf("caching issues of instance %d: %v", instanceID, err)
	}
}

// instanceErrorBody is the mapping the top-level writer uses, as a body to embed
// in a response that is otherwise a success. The status is dropped deliberately:
// the enclosing response is a 200.
func instanceErrorBody(err error) *errorBody {
	_, code, message := instanceErrorFor(err)

	return &errorBody{Code: code, Message: message}
}

// browseURL is the human-facing link to an issue. An instance migrated from a
// gateway URL has no site to link to, and the empty string is how the view learns
// to render the key as plain text instead of a dead anchor.
func browseURL(siteURL, key string) string {
	if siteURL == "" {
		return ""
	}

	return strings.TrimSuffix(siteURL, "/") + "/browse/" + key
}
