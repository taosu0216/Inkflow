CREATE TABLE browser_previews(
  digest TEXT PRIMARY KEY, room TEXT NOT NULL REFERENCES artifacts(id),
  parent TEXT NOT NULL REFERENCES passes(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX by_expiry ON browser_previews(expires);
CREATE INDEX parent_preview ON browser_previews(parent);
