package jira

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
)

// Person is a Jira user as the details modal shows one.
type Person struct{ AccountID, DisplayName string }

// IssueDetails is an Issue plus what only the details modal reads.
type IssueDetails struct {
	Issue
	Reporter        *Person // nil when Jira has none
	Priority        string  // "" when none
	DescriptionHTML string  // renderedFields.description; "" when null or absent
}

type detailsResponse struct {
	Key    string `json:"key"`
	Fields struct {
		issueFields
		Reporter *Person `json:"reporter"`
		Priority *struct {
			Name string `json:"name"`
		} `json:"priority"`
	} `json:"fields"`
	RenderedFields struct {
		Description *string `json:"description"`
	} `json:"renderedFields"`
}

// IssueDetails reads one issue with its rendered description. "description"
// must be named, or renderedFields.description comes back empty.
func (c *Client) IssueDetails(ctx context.Context, key string) (*IssueDetails, error) {
	fields := append(slices.Clone(issueFieldNames), "reporter", "priority", "description")
	query := url.Values{"fields": {strings.Join(fields, ",")}, "expand": {"renderedFields"}}

	var resp detailsResponse
	if err := c.do(ctx, http.MethodGet, "/rest/api/3/issue/"+url.PathEscape(key), query, nil, &resp); err != nil {
		return nil, fmt.Errorf("reading details of issue %q: %w", key, err)
	}

	details := &IssueDetails{Issue: issueFrom(resp.Key, resp.Fields.issueFields), Reporter: resp.Fields.Reporter}
	if resp.Fields.Priority != nil {
		details.Priority = resp.Fields.Priority.Name
	}
	if resp.RenderedFields.Description != nil {
		details.DescriptionHTML = *resp.RenderedFields.Description
	}

	return details, nil
}
