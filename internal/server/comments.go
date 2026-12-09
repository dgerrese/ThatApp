package server

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/dgerrese/ThatApp/internal/jira"
)

type commentDTO struct {
	ID       string     `json:"id"`
	Author   *personDTO `json:"author"`
	Created  time.Time  `json:"created"`
	BodyHTML string     `json:"bodyHtml"`
}

type commentPageDTO struct {
	StartAt  int          `json:"startAt"`
	Total    int          `json:"total"`
	Comments []commentDTO `json:"comments"`
}

// handleGetIssueComments reads one page of a ticket's comments live from its
// instance, newest first.
func (s *Server) handleGetIssueComments(w http.ResponseWriter, r *http.Request) {
	id, ok := idFromPath(w, r, "no such instance")
	if !ok {
		return
	}

	// Digits only: ParseUint rejects the sign Atoi would take.
	startAt := uint64(0)
	if v := r.URL.Query().Get("startAt"); v != "" {
		var err error
		if startAt, err = strconv.ParseUint(v, 10, 31); err != nil {
			writeError(w, http.StatusBadRequest, "invalid_request", "startAt must be a whole number, 0 or more")
			return
		}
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

	page, err := client.Comments(ctx, r.PathValue("key"), int(startAt))
	if err != nil {
		// Before the shared mapping, which reads a 404 as a missing account.
		if errors.Is(err, jira.ErrNotFound) {
			writeError(w, http.StatusNotFound, "issue_not_found", "no issue with that key on this instance")
			return
		}
		writeInstanceError(w, err)

		return
	}

	dto := commentPageDTO{StartAt: page.StartAt, Total: page.Total, Comments: make([]commentDTO, 0, len(page.Comments))}
	for _, c := range page.Comments {
		d := commentDTO{ID: c.ID, Created: c.Created.UTC(), BodyHTML: c.BodyHTML}
		if c.Author != nil {
			d.Author = &personDTO{AccountID: c.Author.AccountID, DisplayName: c.Author.DisplayName}
		}
		dto.Comments = append(dto.Comments, d)
	}
	writeJSON(w, http.StatusOK, dto)
}
