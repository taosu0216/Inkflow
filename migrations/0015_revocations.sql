-- What is kept of a deleted account until a service has heard that its approval ends: where to say so and the
-- token to hand back, sealed. Nothing says whose it was. Gone once heard, and after 7 days at the latest.
CREATE TABLE revocations(
  id TEXT PRIMARY KEY, sealed TEXT NOT NULL,
  created INTEGER NOT NULL DEFAULT (unixepoch()), tried INTEGER NOT NULL DEFAULT 0
);
