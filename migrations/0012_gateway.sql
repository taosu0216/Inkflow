-- The connector gateway keeps the accounts and their credentials. Here is only whose each one is.
CREATE TABLE gateway_people(
  person TEXT PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
  -- The person's own token at the gateway, encrypted.
  token TEXT NOT NULL
);
CREATE TABLE gateway_accounts(
  id TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  service TEXT NOT NULL, identity TEXT NOT NULL
);
CREATE INDEX gateway_identity ON gateway_accounts(identity);
-- An approval in progress. The state is cleared when its page comes back.
CREATE TABLE gateway_signins(
  request TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  -- The browser session that asked. Only it may finish the approval.
  session TEXT,
  service TEXT NOT NULL, state TEXT UNIQUE, expires INTEGER NOT NULL
);
