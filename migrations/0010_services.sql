-- One row for each account a person connected, whichever source keeps its credential. `external` is the
-- source's own id of the account and never comes from a browser. `slug` starts the names of its operations.
CREATE TABLE services(
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES people(id), source TEXT NOT NULL, service TEXT NOT NULL,
  external TEXT NOT NULL, slug TEXT NOT NULL, name TEXT NOT NULL, account TEXT, host TEXT,
  sign TEXT NOT NULL DEFAULT 'approve', expired INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL DEFAULT (unixepoch()), UNIQUE(owner, slug), UNIQUE(source, external)
);
-- "Let members use it too" is per space. The account stays its owner's.
CREATE TABLE service_spaces(
  service TEXT NOT NULL REFERENCES services(id) ON DELETE CASCADE, workspace TEXT NOT NULL REFERENCES workspaces(id),
  PRIMARY KEY(service, workspace)
);
CREATE INDEX shared_services ON service_spaces(workspace);
ALTER TABLE connections ADD COLUMN service TEXT REFERENCES services(id) ON DELETE CASCADE;
CREATE INDEX service_actions ON connections(service);
-- An approval which waits on another site's page. The browser only learns `id`.
CREATE TABLE service_requests(
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES people(id), source TEXT NOT NULL, request TEXT NOT NULL,
  expires INTEGER NOT NULL
);
-- The accounts this site keeps itself: an address, and how to sign in there. `config` is sealed, and
-- `address` is a digest of it, so connecting the same place again renews the same account.
CREATE TABLE direct_accounts(
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES people(id), service TEXT NOT NULL, address TEXT NOT NULL,
  config TEXT NOT NULL, grant_id TEXT REFERENCES oauth_grants(id) ON DELETE SET NULL, name TEXT NOT NULL, label TEXT,
  request TEXT, outcome INTEGER NOT NULL DEFAULT 0, reason TEXT, ready INTEGER NOT NULL DEFAULT 0,
  expires INTEGER NOT NULL, UNIQUE(owner, address)
);
CREATE INDEX direct_requests ON direct_accounts(request);
-- What this site is known as at one authorization server, shared by everyone here. `client` is sealed.
CREATE TABLE oauth_clients(
  key TEXT PRIMARY KEY, issuer TEXT NOT NULL, origin TEXT NOT NULL, kind TEXT NOT NULL, client TEXT NOT NULL,
  created INTEGER NOT NULL DEFAULT (unixepoch()), UNIQUE(issuer, origin)
);
