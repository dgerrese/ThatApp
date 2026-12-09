package server

import (
	"context"
	"database/sql"
	"errors"
	"net/http"

	"github.com/dgerrese/ThatApp/internal/jira"
)

type reporterDTO struct {
	AccountID   string `json:"accountId"`
	DisplayName string `json:"displayName"`
}

type issueDetailsDTO struct {
	InstanceID      int64        `json:"instanceId"`
	IssueKey        string       `json:"issueKey"`
	Summary         string       `json:"summary"`
	Status          string       `json:"status"`
	Priority        string       `json:"priority"`
	Reporter        *reporterDTO `json:"reporter"`
	DescriptionHTML string       `json:"descriptionHtml"`
	SiteURL         string       `json:"siteUrl"`
	URL             string       `json:"url"`
}

// handleGetIssueDetails reads one ticket live from its instance and writes its
// estimate figures into issue_cache before answering, so the next read of the
// estimates already sees them.
func (s *Server) handleGetIssueDetails(w http.ResponseWriter, r *http.Request) {
	id, ok := idFromPath(w, r, "no such instance")
	if !ok {
		return
	}

	inst, err := s.db.Instance(r.Context(), id)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "instance_not_found", "no such instance")
			return
		}
		writeError(w, http.StatusInternalServerError, "store_failed", "could not read the instance")

		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), issueFetchTimeout)
	defer cancel()

	client, err := s.clients.forInstance(ctx, inst)
	if err != nil {
		writeInstanceError(w, err)
		return
	}

	details, err := client.IssueDetails(ctx, r.PathValue("key"))
	if err != nil {
		// Before the shared mapping, which reads a 404 as a missing account.
		if errors.Is(err, jira.ErrNotFound) {
			writeError(w, http.StatusNotFound, "issue_not_found", "no issue with that key on this instance")
			return
		}
		writeInstanceError(w, err)

		return
	}

	s.cacheIssues(r.Context(), inst.ID, []jira.Issue{details.Issue})

	dto := issueDetailsDTO{
		InstanceID: inst.ID, IssueKey: details.Key, Summary: details.Summary, Status: details.Status,
		Priority: details.Priority, DescriptionHTML: details.DescriptionHTML,
		SiteURL: inst.SiteURL, URL: browseURL(inst.SiteURL, details.Key),
	}
	if details.Reporter != nil {
		dto.Reporter = &reporterDTO{AccountID: details.Reporter.AccountID, DisplayName: details.Reporter.DisplayName}
	}
	writeJSON(w, http.StatusOK, dto)
}
