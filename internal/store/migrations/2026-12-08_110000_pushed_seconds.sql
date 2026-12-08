ALTER TABLE time_entries ADD COLUMN pushed_seconds INTEGER;
UPDATE time_entries SET pushed_seconds = seconds WHERE worklog_id IS NOT NULL;
