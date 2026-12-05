CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  sender TEXT NOT NULL,
  payload TEXT,
  issue_number INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  dispatch_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS submissions_dispatch ON submissions (status, dispatch_at);
CREATE INDEX IF NOT EXISTS submissions_created ON submissions (created_at);
CREATE INDEX IF NOT EXISTS submissions_sender ON submissions (sender, created_at);
