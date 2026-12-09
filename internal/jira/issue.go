package jira

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strings"
)

type issueResponse struct {
	Key    string      `json:"key"`
	Fields issueFields `json:"fields"`
}

// Issue returns one issue by key. A key that does not exist on this site is
// ErrNotFound, which the caller reads as an ordinary answer rather than a fault.
func (c *Client) Issue(ctx context.Context, key string) (*Issue, error) {
	query := url.Values{"fields": {strings.Join(issueFieldNames, ",")}}

	var resp issueResponse
	path := "/rest/api/3/issue/" + url.PathEscape(key)
	if err := c.do(ctx, http.MethodGet, path, query, nil, &resp); err != nil {
		return nil, fmt.Errorf("reading issue %q: %w", key, err)
	}

	issue := issueFrom(resp.Key, resp.Fields)

	return &issue, nil
}
