package jira

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"time"
)

// CommentPageSize is how many comments one Comments call reads.
const CommentPageSize = 10

// Comment is one issue comment as the details modal shows it.
type Comment struct {
	ID       string
	Author   *Person // nil when Jira sends none
	Created  time.Time
	BodyHTML string // renderedBody; "" when absent
}

// CommentPage is one page of an issue's comments, newest first.
type CommentPage struct {
	StartAt, Total int
	Comments       []Comment // never nil
}

type commentsResponse struct {
	StartAt  int `json:"startAt"`
	Total    int `json:"total"`
	Comments []struct {
		ID           string  `json:"id"`
		Author       *Person `json:"author"`
		Created      string  `json:"created"`
		RenderedBody string  `json:"renderedBody"`
	} `json:"comments"`
}

// Comments reads one page of an issue's comments, newest first. renderedBody
// must be expanded, or the HTML comes back empty.
func (c *Client) Comments(ctx context.Context, key string, startAt int) (*CommentPage, error) {
	query := url.Values{
		"orderBy":    {"-created"},
		"startAt":    {strconv.Itoa(startAt)},
		"maxResults": {strconv.Itoa(CommentPageSize)},
		"expand":     {"renderedBody"},
	}

	var resp commentsResponse
	if err := c.do(ctx, http.MethodGet, "/rest/api/3/issue/"+url.PathEscape(key)+"/comment", query, nil, &resp); err != nil {
		return nil, fmt.Errorf("reading comments of issue %q: %w", key, err)
	}

	page := &CommentPage{StartAt: resp.StartAt, Total: resp.Total, Comments: make([]Comment, 0, len(resp.Comments))}
	for _, rc := range resp.Comments {
		created, err := time.Parse(startedLayout, rc.Created)
		if err != nil {
			return nil, fmt.Errorf("comment %s: parsing created %q: %w", rc.ID, rc.Created, err)
		}
		page.Comments = append(page.Comments, Comment{ID: rc.ID, Author: rc.Author, Created: created, BodyHTML: rc.RenderedBody})
	}

	return page, nil
}
