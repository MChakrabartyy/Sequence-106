CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  secret_hash TEXT NOT NULL UNIQUE,
  created_ms INTEGER NOT NULL
) STRICT;

CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  ending TEXT NOT NULL,
  created_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX api_keys_by_workspace ON api_keys (workspace_id);

-- The files themselves are in the workspace's vault.
CREATE TABLE recordings (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  format TEXT NOT NULL,
  market TEXT NOT NULL,
  messages INTEGER NOT NULL,
  gap_count INTEGER NOT NULL,
  missing INTEGER NOT NULL,
  trusted_share REAL NOT NULL,
  ends TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_ms INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL,
  share_token TEXT UNIQUE,
  report TEXT NOT NULL
) STRICT;
CREATE INDEX recordings_by_workspace ON recordings (workspace_id, created_ms);
CREATE INDEX recordings_by_expiry ON recordings (expires_ms, bytes);

-- How often something happened in one window of time.
CREATE TABLE counters (
  name TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX counters_by_expiry ON counters (expires_ms);
