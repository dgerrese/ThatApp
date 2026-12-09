package jira

import (
	"context"
	"fmt"
	"net/http"
	"strings"
)

// assignedJQL is deliberately bounded — /rest/api/3/search/jql rejects unbounded
// queries — and ordered so the most recently touched work surfaces first.
const assignedJQL = `assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC`

// searchPageSize is the number of issues requested per page.
const searchPageSize = 100

// maxSearchPages bounds the paging loop. Jira signals the end by omitting
// nextPageToken, but a misbehaving or looping server must not hang the fan-out.
const maxSearchPages = 100

// Issue is the subset of a Jira issue this app renders.
type Issue struct {
	Key     string
	Summary string
	Status  string
	// nil means Jira holds no original estimate; a pointer to 0 is an estimate of zero.
	OriginalEstimateSeconds *int
	TimeSpentSeconds        int
}

type searchRequest struct {
	JQL           string   `json:"jql"`
	Fields        []string `json:"fields"`
	MaxResults    int      `json:"maxResults"`
	NextPageToken string   `json:"nextPageToken,omitempty"`
}

// issueFieldNames is what every read asks for; naming fields is not optional,
// since with none named the search endpoint returns ids only.
var issueFieldNames = []string{"summary", "status", "timetracking"}

type issueFields struct {
	Summary string `json:"summary"`
	Status  struct {
		Name string `json:"name"`
	} `json:"status"`
	TimeTracking struct {
		OriginalEstimateSeconds *int `json:"originalEstimateSeconds"`
		TimeSpentSeconds        int  `json:"timeSpentSeconds"`
	} `json:"timetracking"`
}

func issueFrom(key string, f issueFields) Issue {
	return Issue{
		Key:                     key,
		Summary:                 f.Summary,
		Status:                  f.Status.Name,
		OriginalEstimateSeconds: f.TimeTracking.OriginalEstimateSeconds,
		TimeSpentSeconds:        f.TimeTracking.TimeSpentSeconds,
	}
}

type searchResponse struct {
	Issues []struct {
		Key    string      `json:"key"`
		Fields issueFields `json:"fields"`
	} `json:"issues"`
	// Absent on the last page, which is how the end of the results is signalled.
	NextPageToken string `json:"nextPageToken"`
}

// SearchAssigned returns the issues assigned to the authenticated user that are
// not in a Done status category, most recently updated first.
func (c *Client) SearchAssigned(ctx context.Context) ([]Issue, error) {
	issues := []Issue{}
	token := ""

	for range maxSearchPages {
		body := searchRequest{
			JQL:           assignedJQL,
			Fields:        issueFieldNames,
			MaxResults:    searchPageSize,
			NextPageToken: token,
		}

		var resp searchResponse
		if err := c.do(ctx, http.MethodPost, "/rest/api/3/search/jql", nil, body, &resp); err != nil {
			return nil, fmt.Errorf("searching assigned issues: %w", err)
		}

		for _, raw := range resp.Issues {
			issues = append(issues, issueFrom(raw.Key, raw.Fields))
		}

		if resp.NextPageToken == "" {
			return issues, nil
		}
		if resp.NextPageToken == token {
			return nil, fmt.Errorf("searching assigned issues: nextPageToken %q repeated; refusing to loop", token)
		}
		token = resp.NextPageToken
	}

	return nil, fmt.Errorf("searching assigned issues: stopped after %d pages", maxSearchPages)
}

// escapeJQL makes a user's text safe inside a JQL string literal. Backslashes
// go first: escaping them after the quotes would escape the backslashes this
// function just added.
func escapeJQL(query string) string {
	escaped := strings.ReplaceAll(query, `\`, `\\`)

	return strings.ReplaceAll(escaped, `"`, `\"`)
}

// stripTrailingWildcard drops any `*` a user already typed at the end of their
// query. SearchText appends its own trailing `*` to build a prefix match, and
// the right-hand side of JQL's `~` is Lucene syntax: a query of "secur*" left
// alone would double-wildcard into "secur**", which Jira answers with a 400.
func stripTrailingWildcard(query string) string {
	return strings.TrimRight(query, "*")
}

// SearchText finds issues whose summary starts a word with query, most
// recently updated first, regardless of status — unlike SearchAssigned, this
// is used to find one specific issue, including finished work. It does not
// match keys: `key = "..."` is a 400 from Jira, not an empty result, on an
// instance that does not hold the project, so an exact key lookup is the
// server's job (client.Issue), never this JQL.
//
// Three properties of Jira's ~ operator shape the summary term and cannot be
// worked around here: it matches word prefixes rather than substrings, a
// leading wildcard is rejected by the endpoint outright, and the * belongs
// inside the quotes. So "secur" finds "security" and "curity" finds nothing.
//
// Unlike SearchAssigned this does not page: limit already bounds the answer to
// what the caller asked for, and a second page is latency spent on results
// nobody asked to see.
func (c *Client) SearchText(ctx context.Context, query string, limit int) ([]Issue, error) {
	jql := fmt.Sprintf(`summary ~ "%s*" ORDER BY updated DESC`, escapeJQL(stripTrailingWildcard(query)))

	body := searchRequest{
		JQL:        jql,
		Fields:     issueFieldNames,
		MaxResults: limit,
	}

	var resp searchResponse
	if err := c.do(ctx, http.MethodPost, "/rest/api/3/search/jql", nil, body, &resp); err != nil {
		return nil, fmt.Errorf("searching for %q: %w", query, err)
	}

	issues := []Issue{}
	for _, raw := range resp.Issues {
		issues = append(issues, issueFrom(raw.Key, raw.Fields))
	}

	return issues, nil
}
