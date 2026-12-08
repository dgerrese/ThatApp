package store

import (
	"context"
	"fmt"
	"time"
)

// CachedIssue is what the server last read from Jira about one issue.
type CachedIssue struct {
	InstanceID int64
	IssueKey   string
	Summary    string
	// Nil means the writer never read the figures; a writer that did not read
	// them leaves the stored pair alone.
	OriginalEstimateSeconds *int
	TimeSpentSeconds        *int
}

// CacheIssues upserts every issue in one transaction, so a failed write leaves
// the cache as it was.
func (s *Store) CacheIssues(ctx context.Context, issues []CachedIssue) error {
	if len(issues) == 0 {
		return nil
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("beginning transaction to cache issues: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	// Truncated because updated_at is stored as RFC3339, as CreatePin does.
	updatedAt := time.Now().UTC().Truncate(time.Second).Format(time.RFC3339)
	for _, issue := range issues {
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO issue_cache
			   (instance_id, issue_key, summary, original_estimate_seconds, time_spent_seconds, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?)
			 ON CONFLICT(instance_id, issue_key)
			 DO UPDATE SET summary = excluded.summary, updated_at = excluded.updated_at,
			   original_estimate_seconds = CASE WHEN excluded.time_spent_seconds IS NULL
			     THEN issue_cache.original_estimate_seconds ELSE excluded.original_estimate_seconds END,
			   time_spent_seconds = CASE WHEN excluded.time_spent_seconds IS NULL
			     THEN issue_cache.time_spent_seconds ELSE excluded.time_spent_seconds END`,
			issue.InstanceID, issue.IssueKey, issue.Summary,
			issue.OriginalEstimateSeconds, issue.TimeSpentSeconds, updatedAt,
		); err != nil {
			return fmt.Errorf("caching %q on instance %d: %w", issue.IssueKey, issue.InstanceID, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("committing cached issues: %w", err)
	}

	return nil
}

// CachedIssues returns every cached issue; the slice is empty, never nil.
func (s *Store) CachedIssues(ctx context.Context) ([]CachedIssue, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT instance_id, issue_key, summary, original_estimate_seconds, time_spent_seconds
		 FROM issue_cache`)
	if err != nil {
		return nil, fmt.Errorf("querying cached issues: %w", err)
	}
	defer func() { _ = rows.Close() }()

	issues := []CachedIssue{}
	for rows.Next() {
		var issue CachedIssue
		if err := rows.Scan(&issue.InstanceID, &issue.IssueKey, &issue.Summary,
			&issue.OriginalEstimateSeconds, &issue.TimeSpentSeconds); err != nil {
			return nil, fmt.Errorf("scanning cached issue: %w", err)
		}
		issues = append(issues, issue)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterating cached issues: %w", err)
	}

	return issues, nil
}

// AdjustCachedTimeSpent moves the cached time spent by deltaSeconds, never below
// zero. It never inserts, and a row whose time spent was never read stays NULL.
func (s *Store) AdjustCachedTimeSpent(ctx context.Context, instanceID int64, issueKey string, deltaSeconds int) error {
	if _, err := s.db.ExecContext(ctx,
		`UPDATE issue_cache SET time_spent_seconds = MAX(0, time_spent_seconds + ?)
		 WHERE instance_id = ? AND issue_key = ?`,
		deltaSeconds, instanceID, issueKey,
	); err != nil {
		return fmt.Errorf("adjusting cached time spent of %q on instance %d: %w", issueKey, instanceID, err)
	}

	return nil
}
