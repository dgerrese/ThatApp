package server

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/dgerrese/ThatApp/internal/atlassian"
	"github.com/dgerrese/ThatApp/internal/jira"
	"github.com/dgerrese/ThatApp/internal/store"
)

// instanceDTO is the response shape. It is written out rather than reusing
// store.Instance so that adding a field to the store struct cannot leak a token
// into a response.
type instanceDTO struct {
	ID         int64  `json:"id"`
	Name       string `json:"name"`
	SiteURL    string `json:"siteUrl"`
	APIBaseURL string `json:"apiBaseUrl"`
	Email      string `json:"email"`
	CreatedAt  string `json:"createdAt"`
	ColourSlot int    `json:"colourSlot"`
	ColourHue  *int   `json:"colourHue,omitempty"`
}

type instanceListDTO struct {
	Instances      []instanceDTO `json:"instances"`
	NextColourSlot int           `json:"nextColourSlot"`
}

func dtoFromInstance(inst store.Instance) instanceDTO {
	return instanceDTO{
		ID:         inst.ID,
		Name:       inst.Name,
		SiteURL:    inst.SiteURL,
		APIBaseURL: inst.APIBaseURL,
		Email:      inst.Email,
		CreatedAt:  inst.CreatedAt.Format(time.RFC3339),
		ColourSlot: inst.ColourSlot,
		ColourHue:  inst.ColourHue,
	}
}

// instancePositions indexes instances by their 0-based position in this
// slice: display order, store.Instances' sort_order. It says nothing about
// colour, which is each instance's chosen ColourHue (#33), else its ColourSlot's,
// and survives a reorder.
// Handlers join it into their DTOs from here rather than have the browser
// fetch /api/instances to resolve an id, which would be a round trip to answer
// a question the server already had in hand.
func instancePositions(instances []store.Instance) map[int64]int {
	positions := make(map[int64]int, len(instances))
	for i, inst := range instances {
		positions[inst.ID] = i
	}

	return positions
}

// instanceRequest is the body POST and PATCH accept. An empty Token on PATCH
// means "keep the stored one".
type instanceRequest struct {
	Name      string          `json:"name"`
	SiteURL   string          `json:"siteUrl"`
	Email     string          `json:"email"`
	Token     string          `json:"token"`
	ColourHue json.RawMessage `json:"colourHue"`
}

func (s *Server) handleListInstances(w http.ResponseWriter, r *http.Request) {
	instances, err := s.db.Instances(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "store_failed", "could not read the stored instances")
		return
	}
	next, err := s.db.NextColourSlot(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "store_failed", "could not read the next colour slot")
		return
	}

	list := instanceListDTO{Instances: make([]instanceDTO, 0, len(instances)), NextColourSlot: next}
	for _, inst := range instances {
		list.Instances = append(list.Instances, dtoFromInstance(inst))
	}

	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleSetInstanceOrder(w http.ResponseWriter, r *http.Request) {
	var req struct {
		IDs []int64 `json:"ids"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "the request body is not valid JSON")
		return
	}

	if err := s.db.SetInstanceOrder(r.Context(), req.IDs); err != nil {
		if errors.Is(err, store.ErrNotAPermutation) {
			writeError(w, http.StatusBadRequest, "invalid_order", "the order must name every instance exactly once")
			return
		}
		writeError(w, http.StatusInternalServerError, "store_failed", "could not store the instance order")
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleCreateInstance(w http.ResponseWriter, r *http.Request) {
	fields, ok := decodeInstanceRequest(w, r, true)
	if !ok {
		return
	}

	apiBase, err := s.clients.apiBaseForSite(r.Context(), fields.SiteURL)
	if err != nil {
		writeInstanceError(w, err)
		return
	}

	// Verify before storing: an instance must not be storable in a state that
	// silently returns nothing.
	if !verifyJiraCredentials(w, r, apiBase, fields.Email, fields.Token) {
		return
	}

	sealed, err := s.sealer.Seal(fields.Token)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "seal_failed", "could not encrypt the API token")
		return
	}

	inst, err := s.db.CreateInstance(r.Context(), store.InstanceInput{
		Name: fields.Name, SiteURL: fields.SiteURL, APIBaseURL: apiBase, Email: fields.Email, TokenEnc: sealed, ColourHue: fields.ColourHue,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "store_failed", "could not store the instance")
		return
	}

	writeJSON(w, http.StatusCreated, dtoFromInstance(*inst))
}

// instanceFields is the request body validated for both POST and PATCH: a
// trimmed name and email, a normalized site URL, and the token exactly as the
// client sent it. Token requirements differ per verb — POST requires a
// non-empty one, PATCH treats an empty one as "keep the stored one" — so that
// distinction stays with the caller.
type instanceFields struct {
	Name      string
	Email     string
	SiteURL   string
	Token     string
	ColourHue *int
}

// decodeInstanceRequest reads and validates the fields common to POST and
// PATCH bodies, in the order each field is checked: name, email, then
// (only when requireToken) the token, then the site URL, then the colour hue.
// It writes the error response itself and returns ok=false on any failure, so
// callers can return immediately.
func decodeInstanceRequest(w http.ResponseWriter, r *http.Request, requireToken bool) (instanceFields, bool) {
	var req instanceRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "the request body is not valid JSON")
		return instanceFields{}, false
	}

	name := strings.TrimSpace(req.Name)
	email := strings.TrimSpace(req.Email)
	if name == "" {
		writeError(w, http.StatusBadRequest, "invalid_name", "a name is required")
		return instanceFields{}, false
	}
	if email == "" {
		writeError(w, http.StatusBadRequest, "invalid_email", "an account email is required")
		return instanceFields{}, false
	}
	if requireToken && req.Token == "" {
		writeError(w, http.StatusBadRequest, "missing_token", "an API token is required")
		return instanceFields{}, false
	}
	siteURL, err := atlassian.NormalizeSiteURL(req.SiteURL)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_site_url", err.Error())
		return instanceFields{}, false
	}
	colourHue, ok := colourHueFrom(req.ColourHue)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_colour_hue", "the colour must be a multiple of 5 from 0 to 355")
		return instanceFields{}, false
	}

	return instanceFields{Name: name, Email: email, SiteURL: siteURL, Token: req.Token, ColourHue: colourHue}, true
}

// verifyJiraCredentials confirms email and token authenticate against apiBase.
// It writes the error response itself and returns false on any failure, so
// callers can return immediately.
func verifyJiraCredentials(w http.ResponseWriter, r *http.Request, apiBase, email, token string) bool {
	client, err := jira.New(apiBase, email, token)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_site_url", err.Error())
		return false
	}
	if _, err := client.Myself(r.Context()); err != nil {
		writeInstanceError(w, err)
		return false
	}

	return true
}

func (s *Server) handleUpdateInstance(w http.ResponseWriter, r *http.Request) {
	id, ok := idFromPath(w, r, "no such instance")
	if !ok {
		return
	}

	existing, err := s.db.Instance(r.Context(), id)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "no such instance")
			return
		}
		writeError(w, http.StatusInternalServerError, "store_failed", "could not read the instance")
		return
	}

	fields, ok := decodeInstanceRequest(w, r, false)
	if !ok {
		return
	}

	// Every write that stores an instance re-verifies, with the owner's one
	// exception (#33): a change to the colour alone touches nothing Jira checks,
	// so it saves, contacting nothing, while Jira is unreachable. A typed token
	// always counts as a change.
	in := store.InstanceInput{
		Name: existing.Name, SiteURL: existing.SiteURL, APIBaseURL: existing.APIBaseURL,
		Email: existing.Email, TokenEnc: existing.TokenEnc, ColourHue: fields.ColourHue,
	}
	colourOnly := fields.ColourHue != nil && fields.Token == "" &&
		fields.Name == existing.Name && fields.Email == existing.Email && fields.SiteURL == existing.SiteURL
	if !colourOnly {
		if in, ok = s.verifiedInstanceInput(w, r, existing, fields); !ok {
			return
		}
	}

	if err := s.db.UpdateInstance(r.Context(), id, in); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "no such instance")
			return
		}
		writeError(w, http.StatusInternalServerError, "store_failed", "could not update the instance")
		return
	}

	updated, err := s.db.Instance(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "store_failed", "could not read the updated instance")
		return
	}

	writeJSON(w, http.StatusOK, dtoFromInstance(*updated))
}

// verifiedInstanceInput resolves the API base for fields' site and checks the
// credentials against it, returning what to store. It writes the error response
// itself and returns false on any failure, so callers can return immediately.
func (s *Server) verifiedInstanceInput(
	w http.ResponseWriter, r *http.Request, existing *store.Instance, fields instanceFields,
) (store.InstanceInput, bool) {
	// An empty token means "keep the stored one", so re-verification never
	// forces the credential to be re-entered.
	token := fields.Token
	sealed := existing.TokenEnc
	var err error
	if token == "" {
		token, err = s.sealer.Open(existing.TokenEnc)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "seal_failed", "could not read the stored token")
			return store.InstanceInput{}, false
		}
	} else {
		sealed, err = s.sealer.Seal(token)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "seal_failed", "could not encrypt the API token")
			return store.InstanceInput{}, false
		}
	}

	// The site URL may have changed, so the API base is resolved afresh rather
	// than reused.
	apiBase, err := s.clients.apiBaseForSite(r.Context(), fields.SiteURL)
	if err != nil {
		writeInstanceError(w, err)
		return store.InstanceInput{}, false
	}

	if !verifyJiraCredentials(w, r, apiBase, fields.Email, token) {
		return store.InstanceInput{}, false
	}

	return store.InstanceInput{
		Name: fields.Name, SiteURL: fields.SiteURL, APIBaseURL: apiBase, Email: fields.Email,
		TokenEnc: sealed, ColourHue: fields.ColourHue,
	}, true
}

// handleDeleteInstance removes an instance and, through the schema's
// ON DELETE CASCADE, its pins, time entries and timer. It contacts Jira not at
// all: there is nothing left to verify, and a site being down must not strand a
// row the user is trying to remove.
func (s *Server) handleDeleteInstance(w http.ResponseWriter, r *http.Request) {
	id, ok := idFromPath(w, r, "no such instance")
	if !ok {
		return
	}

	if err := s.db.DeleteInstance(r.Context(), id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "no such instance")
			return
		}
		writeError(w, http.StatusInternalServerError, "store_failed", "could not delete the instance")
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

// connectionTestDTO reports who Jira resolved the credentials to. The account
// id is the assertion: a 2xx from any endpoint is not one, which is why this
// route exists at all.
type connectionTestDTO struct {
	AccountID   string `json:"accountId"`
	DisplayName string `json:"displayName"`
}

func (s *Server) handleTestInstance(w http.ResponseWriter, r *http.Request) {
	id, ok := idFromPath(w, r, "no such instance")
	if !ok {
		return
	}

	inst, err := s.db.Instance(r.Context(), id)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "no such instance")
			return
		}
		writeError(w, http.StatusInternalServerError, "store_failed", "could not read the instance")
		return
	}

	client, err := s.clients.forInstance(r.Context(), inst)
	if err != nil {
		writeInstanceError(w, err)
		return
	}

	me, err := client.Myself(r.Context())
	if err != nil {
		writeInstanceError(w, err)
		return
	}

	writeJSON(w, http.StatusOK, connectionTestDTO{
		AccountID: me.AccountID, DisplayName: me.DisplayName,
	})
}

// instanceErrorFor maps the errors a Jira round trip produces onto a status, a
// stable code and a message. Rejected credentials are the user's to fix in
// Settings; an unreachable site is not a server fault, so neither is a 500.
//
// It returns the mapping rather than writing it, because the assigned-issues
// fan-out embeds the same code and message in a response that is otherwise a
// success.
func instanceErrorFor(err error) (status int, code, message string) {
	switch {
	case errors.Is(err, atlassian.ErrTenantUnreadable):
		status, code, message = http.StatusBadGateway, "tenant_unreadable",
			"could not read the site's tenant info; check the site URL and that the site is reachable"
	case errors.Is(err, jira.ErrUnauthorized):
		status, code, message = http.StatusUnauthorized, "credentials_rejected",
			"Jira did not accept the API token for this request; check the token and its scopes"
	case errors.Is(err, jira.ErrForbidden):
		status, code, message = http.StatusForbidden, "permission_denied",
			"your Jira account lacks permission for this"
	case errors.Is(err, jira.ErrRateLimited):
		var limited *jira.RateLimitError
		wait := "shortly"
		if errors.As(err, &limited) && limited.Wait > 0 {
			wait = "in " + waitPhrase(limited.Wait)
		}
		status, code, message = http.StatusServiceUnavailable, "rate_limited",
			"Jira is rate-limiting requests; try again "+wait
	case errors.Is(err, jira.ErrNotFound):
		status, code, message = http.StatusBadGateway, "account_not_found",
			"the site answered but this account has no access to it; check the site URL and account email"
	case errors.Is(err, jira.ErrUnreachable):
		status, code, message = http.StatusBadGateway, "instance_unreachable", "the Jira site could not be reached"
	default:
		status, code, message = http.StatusInternalServerError, "unexpected", "an unexpected error occurred"
	}

	// A cancelled request is the browser leaving, not Jira failing: the issue
	// search cancels its in-flight fetch on every debounced keystroke, and
	// leaving Today/Week mid-fan-out does the same. context.DeadlineExceeded
	// is still logged — that is a real timeout.
	if !errors.Is(err, context.Canceled) {
		// Jira's own words live only in err (CB#79); the response deliberately
		// carries a fixed message, so this line is the one place they survive.
		// A body carrying its own newlines (a proxy's HTML error page, say)
		// would otherwise spread this one failure across several log lines.
		text := strings.ReplaceAll(strings.ReplaceAll(err.Error(), "\r\n", " "), "\n", " ")
		log.Printf("instance error, answered %s: %s", code, text)
	}

	return status, code, message
}

// waitPhrase renders a Retry-After wait for a person: seconds under a minute,
// whole minutes (rounded up) from there. It rounds once, to whole seconds,
// and branches on that — rounding minutes separately would turn a 59.4s wait
// into "60 seconds" instead of "1 minute".
func waitPhrase(wait time.Duration) string {
	seconds := int(math.Ceil(wait.Seconds()))
	if seconds < 60 {
		if seconds == 1 {
			return "1 second"
		}
		return fmt.Sprintf("%d seconds", seconds)
	}
	minutes := (seconds + 59) / 60
	if minutes == 1 {
		return "1 minute"
	}
	return fmt.Sprintf("%d minutes", minutes)
}

func writeInstanceError(w http.ResponseWriter, err error) {
	status, code, message := instanceErrorFor(err)
	writeError(w, status, code, message)
}

// colourHueFrom reads the optional colourHue. Absent gives nil, true. Anything but
// a JSON integer that is a multiple of 5 from 0 to 355 gives nil, false: Atoi
// refuses null, fractions, exponents, strings and booleans.
func colourHueFrom(raw json.RawMessage) (*int, bool) {
	if len(raw) == 0 {
		return nil, true
	}
	hue, err := strconv.Atoi(string(raw))
	if err != nil || hue < 0 || hue > 355 || hue%5 != 0 {
		return nil, false
	}

	return &hue, true
}
