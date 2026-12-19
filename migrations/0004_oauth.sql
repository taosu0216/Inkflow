CREATE TABLE oauth_pending(
  digest TEXT PRIMARY KEY, session TEXT NOT NULL REFERENCES passes(id) ON DELETE CASCADE,
  provider TEXT NOT NULL, origin TEXT NOT NULL, payload TEXT NOT NULL, expires INTEGER NOT NULL,
  UNIQUE(session, provider)
);
CREATE INDEX expired_oauth ON oauth_pending(expires);

CREATE TABLE oauth_grants(
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES people(id), provider TEXT NOT NULL,
  binding TEXT NOT NULL, credentials TEXT NOT NULL, expires INTEGER, renewable INTEGER NOT NULL,
  refreshing INTEGER NOT NULL DEFAULT 0, UNIQUE(owner, provider)
);
ALTER TABLE connections ADD COLUMN oauth TEXT REFERENCES oauth_grants(id) ON DELETE CASCADE;
CREATE INDEX grant_actions ON connections(oauth);
