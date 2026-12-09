CREATE TABLE issue_cache (
  instance_id  INTEGER NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  issue_key    VARCHAR(20) NOT NULL,
  summary      TEXT NOT NULL,
  updated_at   DATETIME NOT NULL,
  PRIMARY KEY (instance_id, issue_key)
);
