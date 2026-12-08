package store

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

// Entry is time logged against one issue on one local day.
//
// Day is the user's local date, resolved against THAT_TIMEZONE by whoever creates
// the entry; StartedAt is the instant that date was resolved from. They are
// stored separately because the container's clock is almost certainly UTC, so
// neither can be derived from the other after the fact.
//
// WorklogID and PushedAt belong to the push (CB#9) and the fetch (CB#10), and they
// are not the same kind of fact. WorklogID records that a worklog exists in
// Jira, which stays true however the entry changes afterwards. PushedAt is the
// claim that what Jira holds is current, which any edit since falsifies.
//
// Three methods write them, each keeping the pair consistent with UpdatedAt
// rather than just filling them in, and each setting PushedSeconds, the
// duration Jira holds, to what it sent or read: RecordWorklogMarkingPushedIfUnchanged
// always records the worklog and moves PushedAt only if the entry has not been
// edited since the push read it, so an edit landing mid-push leaves the row
// dirty against a worklog it still names. CreateFetchedEntry writes both at
// insert time, so a fetched entry reads clean from the instant it exists —
// nothing about it should invite a push to send it straight back.
// OverwriteEntryFromWorklogIfUnchanged moves PushedAt with UpdatedAt, so an
// entry Jira overwrote stays clean too: it is Jira's copy, not an edit of it.
// Whether an entry is unpushed, clean or dirty is computed from those two and
// UpdatedAt on every read, never stored as a flag.
//
// DeletedAt is set while a delete waits for the push (CB#280). Only an entry with
// a worklog is ever marked — one Jira has never seen is removed at once — and
// the mark is the only column a delete or a restore writes.
type Entry struct {
	ID         int64
	InstanceID int64
	IssueKey   string
	Day        string
	StartedAt  time.Time
	Seconds    int
	Comment    string
	WorklogID  string
	PushedAt   *time.Time
	// PushedSeconds is the duration Jira holds for the worklog, 0 until one exists.
	PushedSeconds int
	CreatedAt     time.Time
	UpdatedAt     time.Time
	DeletedAt     *time.Time
}

// EntryInput carries the fields a caller supplies when logging time. Day and
// StartedAt are inputs rather than something the store stamps: the day boundary
// is resolved once, server-side, against the configured zone, which the store
// has no business holding.
type EntryInput struct {
	InstanceID int64
	IssueKey   string
	Day        string
	StartedAt  time.Time
	Seconds    int
	Comment    string
}

// day is cast because the driver parses a column declared DATE into a
// time.Time, which arrives as a full timestamp — "2026-08-21T00:00:00Z" for a
// local date of "2026-08-21". The cast hands back the text as stored.
const entryColumns = `id, instance_id, issue_key, CAST(day AS TEXT) AS day, started_at, seconds,
	comment, worklog_id, pushed_at, pushed_seconds, created_at, updated_at, deleted_at`

func scanEntry(row scanner) (*Entry, error) {
	var (
		entry      Entry
		comment    sql.NullString
		worklogID  sql.NullString
		pushedAt   sql.NullString
		pushedSecs sql.NullInt64
		deletedAt  sql.NullString
		startedAt  string
		createdAt  string
		updatedAt  string
	)
	if err := row.Scan(
		&entry.ID, &entry.InstanceID, &entry.IssueKey, &entry.Day, &startedAt, &entry.Seconds,
		&comment, &worklogID, &pushedAt, &pushedSecs, &createdAt, &updatedAt, &deletedAt,
	); err != nil {
		return nil, err
	}
	entry.Comment = comment.String
	entry.WorklogID = worklogID.String
	entry.PushedSeconds = int(pushedSecs.Int64)

	for _, field := range []struct {
		column string
		text   string
		into   *time.Time
	}{
		{"started_at", startedAt, &entry.StartedAt},
		{"created_at", createdAt, &entry.CreatedAt},
		{"updated_at", updatedAt, &entry.UpdatedAt},
	} {
		parsed, err := time.Parse(time.RFC3339, field.text)
		if err != nil {
			return nil, fmt.Errorf("parsing %s %q: %w", field.column, field.text, err)
		}
		*field.into = parsed
	}

	for _, field := range []struct {
		column string
		text   sql.NullString
		into   **time.Time
	}{
		{"pushed_at", pushedAt, &entry.PushedAt},
		{"deleted_at", deletedAt, &entry.DeletedAt},
	} {
		if !field.text.Valid {
			continue
		}
		parsed, err := time.Parse(time.RFC3339, field.text.String)
		if err != nil {
			return nil, fmt.Errorf("parsing %s %q: %w", field.column, field.text.String, err)
		}
		*field.into = &parsed
	}

	return &entry, nil
}

func scanEntries(rows *sql.Rows, attempted string) ([]Entry, error) {
	defer func() { _ = rows.Close() }()

	entries := []Entry{}
	for rows.Next() {
		entry, err := scanEntry(rows)
		if err != nil {
			return nil, fmt.Errorf("scanning an entry while %s: %w", attempted, err)
		}
		entries = append(entries, *entry)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterating entries while %s: %w", attempted, err)
	}

	return entries, nil
}

// execer is the ExecContext method set *sql.DB and *sql.Tx share, so a write can
// run either directly or inside a transaction without the caller choosing which
// by duplicating it.
type execer interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
}

// insertEntry stores logged time and returns it with its assigned id. It is the
// shared write CreateEntry uses directly and timers.go uses inside the
// transaction that closes a timer, so an entry a timer creates is written by the
// exact same statement as one a manual save creates — nothing marks it as
// timer-made.
func insertEntry(ctx context.Context, q execer, in EntryInput) (*Entry, error) {
	// Truncated because the timestamps are stored as RFC3339, which has
	// one-second resolution. Without this the returned value would not equal the
	// stored one.
	createdAt := time.Now().UTC().Truncate(time.Second)

	// Normalised to UTC because started_at is a text column: an offset preserved
	// here would make SQLite's lexicographic ordering disagree with chronology,
	// and both read paths sort on it.
	startedAt := in.StartedAt.UTC().Truncate(time.Second)

	result, err := q.ExecContext(ctx,
		`INSERT INTO time_entries
		        (instance_id, issue_key, day, started_at, seconds, comment, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		in.InstanceID, in.IssueKey, in.Day, startedAt.Format(time.RFC3339), in.Seconds,
		nullable(in.Comment), createdAt.Format(time.RFC3339), createdAt.Format(time.RFC3339),
	)
	if err != nil {
		return nil, fmt.Errorf("logging %ds against %q on instance %d: %w",
			in.Seconds, in.IssueKey, in.InstanceID, err)
	}

	id, err := result.LastInsertId()
	if err != nil {
		return nil, fmt.Errorf("reading id of new entry for %q: %w", in.IssueKey, err)
	}

	return &Entry{
		ID: id, InstanceID: in.InstanceID, IssueKey: in.IssueKey, Day: in.Day,
		StartedAt: startedAt, Seconds: in.Seconds, Comment: in.Comment,
		CreatedAt: createdAt, UpdatedAt: createdAt,
	}, nil
}

// CreateEntry stores logged time and returns it with its assigned id.
func (s *Store) CreateEntry(ctx context.Context, in EntryInput) (*Entry, error) {
	return insertEntry(ctx, s.db, in)
}

// EntriesForDay returns every entry whose day falls within an inclusive range,
// oldest first. A range covering nothing yields an empty slice, not nil.
func (s *Store) EntriesForDay(ctx context.Context, from, to string) ([]Entry, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT `+entryColumns+`
		   FROM time_entries
		  WHERE day BETWEEN ? AND ?
		  ORDER BY day, started_at, id`, from, to)
	if err != nil {
		return nil, fmt.Errorf("querying entries from %s to %s: %w", from, to, err)
	}

	return scanEntries(rows, fmt.Sprintf("reading entries from %s to %s", from, to))
}

// UpdateEntry rewrites an entry's duration and comment and returns the stored
// row. Day and started_at are never touched — the start time is not editable,
// and moving an entry between days would let the browser rewrite history the
// server stamped. A missing id yields an error wrapping sql.ErrNoRows.
//
// updated_at moves on every call, including one that writes the same seconds and
// comment back. That marks a clean, pushed entry dirty and has CB#9 re-push it,
// which is deliberate: the push is idempotent, so the cost is one redundant
// request, and that is cheaper than diffing the row to decide.
func (s *Store) UpdateEntry(
	ctx context.Context, id int64, seconds int, comment string,
) (*Entry, error) {
	// Moving updated_at is half of what makes an entry dirty for CB#9's push.
	updatedAt := time.Now().UTC().Truncate(time.Second)

	result, err := s.db.ExecContext(ctx,
		`UPDATE time_entries SET seconds = ?, comment = ?, updated_at = ? WHERE id = ?`,
		seconds, nullable(comment), updatedAt.Format(time.RFC3339), id)
	if err != nil {
		return nil, fmt.Errorf("updating entry %d: %w", id, err)
	}
	if err := errNoRowsIfUnaffected(result, "updating entry", id); err != nil {
		return nil, err
	}

	return s.Entry(ctx, id)
}

// DeleteEntry removes logged time. A missing id yields an error wrapping
// sql.ErrNoRows.
func (s *Store) DeleteEntry(ctx context.Context, id int64) error {
	result, err := s.db.ExecContext(ctx, `DELETE FROM time_entries WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("deleting entry %d: %w", id, err)
	}

	return errNoRowsIfUnaffected(result, "deleting entry", id)
}

// RecordWorklogMarkingPushedIfUnchanged names the worklog an entry became, and
// marks the entry pushed only if it has not been edited since the caller read
// it. It reports whether that mark was made.
//
// This is what closes CB#9's lost update. A push reads an entry, calls Jira, then
// records the outcome — and an edit arriving in that window used to be stamped
// pushed and silently never sent. Only pushed_at is guarded on the updated_at
// the caller read, because only pushed_at is a claim about the edit: it says
// Jira holds this text. worklog_id says something the edit cannot make false,
// that a worklog exists, so it is written either way. An entry left with a
// worklog and no mark reads dirty, and the next push updates that worklog
// rather than creating a second one for the same time.
//
// A false return is not an error: it is the guard doing its job.
func (s *Store) RecordWorklogMarkingPushedIfUnchanged(
	ctx context.Context, id int64, worklogID string, pushedSeconds int, pushedAt, expected time.Time,
) (bool, error) {
	result, err := s.db.ExecContext(ctx,
		`UPDATE time_entries SET worklog_id = ?, pushed_seconds = ?, pushed_at = ?
		  WHERE id = ? AND updated_at = ?`,
		worklogID, pushedSeconds,
		pushedAt.UTC().Truncate(time.Second).Format(time.RFC3339),
		id,
		expected.UTC().Truncate(time.Second).Format(time.RFC3339),
	)
	if err != nil {
		return false, fmt.Errorf("recording worklog %s for entry %d: %w", worklogID, id, err)
	}

	affected, err := result.RowsAffected()
	if err != nil {
		return false, fmt.Errorf("counting rows updated for entry %d: %w", id, err)
	}
	if affected == 1 {
		return true, nil
	}

	// The entry was edited while Jira was answering, so the mark is withheld —
	// but the worklog is in Jira and this row is the only thing that can name
	// it. A second statement rather than one with a CASE, so that a crash
	// between the two leaves the same state the guard produces: a worklog id
	// with no mark, which reads dirty.
	if _, err := s.db.ExecContext(ctx,
		`UPDATE time_entries SET worklog_id = ?, pushed_seconds = ? WHERE id = ?`,
		worklogID, pushedSeconds, id,
	); err != nil {
		return false, fmt.Errorf(
			"recording worklog %s for entry %d after an edit landed: %w", worklogID, id, err)
	}

	return false, nil
}

// EntriesWithWorklogs returns one instance's entries that already claim a Jira
// worklog, keyed by that worklog's id.
//
// A map because the fetch asks "does anything hold this worklog" once per
// worklog that comes back, and a unique index makes the key total: no two rows
// on one instance may carry the same worklog_id.
func (s *Store) EntriesWithWorklogs(ctx context.Context, instanceID int64) (map[string]Entry, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT `+entryColumns+`
		   FROM time_entries
		  WHERE instance_id = ? AND worklog_id IS NOT NULL`, instanceID)
	if err != nil {
		return nil, fmt.Errorf("querying pushed entries on instance %d: %w", instanceID, err)
	}

	entries, err := scanEntries(rows, fmt.Sprintf("reading pushed entries on instance %d", instanceID))
	if err != nil {
		return nil, err
	}

	byWorklog := make(map[string]Entry, len(entries))
	for _, entry := range entries {
		byWorklog[entry.WorklogID] = entry
	}

	return byWorklog, nil
}

// CreateFetchedEntry stores time that came from Jira rather than from this app.
//
// updated_at and pushed_at are both `at`, so the entry reads clean the moment it
// exists: it came from Jira, and a push must not send it straight back. That is
// the whole reason this is not CreateEntry followed by a mark — the two writes
// would leave a window where the row reads unpushed, and a push landing in it
// would duplicate the worklog.
func (s *Store) CreateFetchedEntry(
	ctx context.Context, in EntryInput, worklogID string, at time.Time,
) (*Entry, error) {
	stamp := at.UTC().Truncate(time.Second)
	startedAt := in.StartedAt.UTC().Truncate(time.Second)

	result, err := s.db.ExecContext(ctx,
		`INSERT INTO time_entries
		        (instance_id, issue_key, day, started_at, seconds, comment,
		         worklog_id, pushed_at, pushed_seconds, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		in.InstanceID, in.IssueKey, in.Day, startedAt.Format(time.RFC3339), in.Seconds,
		nullable(in.Comment), worklogID, stamp.Format(time.RFC3339), in.Seconds,
		stamp.Format(time.RFC3339), stamp.Format(time.RFC3339),
	)
	if err != nil {
		return nil, fmt.Errorf("storing worklog %s as an entry on %q: %w", worklogID, in.IssueKey, err)
	}

	id, err := result.LastInsertId()
	if err != nil {
		return nil, fmt.Errorf("reading id of the entry for worklog %s: %w", worklogID, err)
	}

	return &Entry{
		ID: id, InstanceID: in.InstanceID, IssueKey: in.IssueKey, Day: in.Day,
		StartedAt: startedAt, Seconds: in.Seconds, Comment: in.Comment,
		WorklogID: worklogID, PushedAt: &stamp, PushedSeconds: in.Seconds,
		CreatedAt: stamp, UpdatedAt: stamp,
	}, nil
}

// OverwriteEntryFromWorklogIfUnchanged replaces a local entry with what Jira
// holds, but only if the entry has not been edited since the caller read it. It
// reports whether the row was written.
//
// The guard is the push's, applied to the fetch: a fetch reads local state once
// and then makes a Jira call per issue before it writes, which is a longer
// window than the push's own for an edit to land in. Overwriting on the strength
// of a copy that predates the edit would discard an unpushed correction, and
// this app has no other copy of one.
//
// A false return is not an error. It means the entry now carries an edit, which
// is the same answer as finding it dirty in the first place: local wins, and the
// caller reports it so the user can choose between the two texts.
//
// Unlike UpdateEntry it does move day and started_at: a worklog whose start was
// changed in Jira belongs to whichever day that start now falls in, and leaving
// the row on its old day would show the time twice over if a later fetch created
// it again. It also moves pushed_at with updated_at, so the entry stays clean —
// this is Jira's copy, not an edit of it.
func (s *Store) OverwriteEntryFromWorklogIfUnchanged(
	ctx context.Context, id int64, expected time.Time, day string, startedAt time.Time,
	seconds int, comment string, at time.Time,
) (bool, error) {
	stamp := at.UTC().Truncate(time.Second)

	result, err := s.db.ExecContext(ctx,
		`UPDATE time_entries
		    SET day = ?, started_at = ?, seconds = ?, comment = ?,
		        pushed_at = ?, pushed_seconds = ?, updated_at = ?
		  WHERE id = ? AND updated_at = ?`,
		day, startedAt.UTC().Truncate(time.Second).Format(time.RFC3339), seconds,
		nullable(comment), stamp.Format(time.RFC3339), seconds, stamp.Format(time.RFC3339), id,
		expected.UTC().Truncate(time.Second).Format(time.RFC3339),
	)
	if err != nil {
		return false, fmt.Errorf("overwriting entry %d from its worklog: %w", id, err)
	}

	affected, err := result.RowsAffected()
	if err != nil {
		return false, fmt.Errorf("counting rows overwritten for entry %d: %w", id, err)
	}

	return affected == 1, nil
}

// Entry reads one entry by id. A missing id yields an error wrapping
// sql.ErrNoRows. It exists for the partial PATCH: a request carrying only a
// duration has to keep the stored comment, and UpdateEntry writes both. That
// read-then-write is not atomic — see handleUpdateEntry on why the interleaving
// is tolerated.
func (s *Store) Entry(ctx context.Context, id int64) (*Entry, error) {
	row := s.db.QueryRowContext(ctx,
		`SELECT `+entryColumns+` FROM time_entries WHERE id = ?`, id)

	entry, err := scanEntry(row)
	if err != nil {
		return nil, fmt.Errorf("reading entry %d: %w", id, err)
	}

	return entry, nil
}

// MarkEntryDeleted records that the entry's delete waits for the next push. A
// second call keeps the first stamp. It writes deleted_at and nothing else:
// updated_at and pushed_at are what the push state is read from, and leaving
// them alone is what lets RestoreEntry hand back exactly the state the entry
// had — pushed stays pushed, dirty stays dirty. A missing id yields an error
// wrapping sql.ErrNoRows.
func (s *Store) MarkEntryDeleted(ctx context.Context, id int64, at time.Time) error {
	result, err := s.db.ExecContext(ctx,
		`UPDATE time_entries SET deleted_at = COALESCE(deleted_at, ?) WHERE id = ?`,
		at.UTC().Truncate(time.Second).Format(time.RFC3339), id)
	if err != nil {
		return fmt.Errorf("marking entry %d deleted: %w", id, err)
	}

	return errNoRowsIfUnaffected(result, "marking entry deleted", id)
}

// RestoreEntry takes back a delete that is waiting for the push and returns
// the row. Like MarkEntryDeleted it touches no other column. A missing id
// yields an error wrapping sql.ErrNoRows.
func (s *Store) RestoreEntry(ctx context.Context, id int64) (*Entry, error) {
	result, err := s.db.ExecContext(ctx,
		`UPDATE time_entries SET deleted_at = NULL WHERE id = ?`, id)
	if err != nil {
		return nil, fmt.Errorf("restoring entry %d: %w", id, err)
	}
	if err := errNoRowsIfUnaffected(result, "restoring entry", id); err != nil {
		return nil, err
	}

	return s.Entry(ctx, id)
}
