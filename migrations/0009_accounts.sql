-- A person is also the sign-in library's user, so ids, works, spaces and grants stay where they are.
-- Every new column may be empty: the code of the previous version keeps inserting people without them.
-- A temporary account is a person with no email address.
ALTER TABLE people ADD COLUMN email TEXT;
ALTER TABLE people ADD COLUMN emailVerified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE people ADD COLUMN image TEXT;
ALTER TABLE people ADD COLUMN createdAt DATE;
ALTER TABLE people ADD COLUMN updatedAt DATE;
CREATE UNIQUE INDEX people_email ON people(email);

-- Browser sessions. `legacy` names the pass of the cookie this session replaced, and `swapped` is when
-- the browser first showed the new cookie, after which the old one stops working.
CREATE TABLE sessions(
  id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE,
  userId TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  expiresAt DATE NOT NULL, createdAt DATE NOT NULL, updatedAt DATE NOT NULL,
  ipAddress TEXT, userAgent TEXT, legacy TEXT, swapped INTEGER
);
CREATE INDEX person_sessions ON sessions(userId);
CREATE UNIQUE INDEX replaced_passes ON sessions(legacy);
CREATE TABLE accounts(
  id TEXT PRIMARY KEY, accountId TEXT NOT NULL, providerId TEXT NOT NULL,
  userId TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  accessToken TEXT, refreshToken TEXT, idToken TEXT, accessTokenExpiresAt DATE, refreshTokenExpiresAt DATE,
  scope TEXT, password TEXT, createdAt DATE NOT NULL, updatedAt DATE NOT NULL
);
CREATE INDEX person_accounts ON accounts(userId);
CREATE UNIQUE INDEX provider_accounts ON accounts(providerId, accountId);
CREATE TABLE verifications(
  id TEXT PRIMARY KEY, identifier TEXT NOT NULL, value TEXT NOT NULL,
  expiresAt DATE NOT NULL, createdAt DATE NOT NULL, updatedAt DATE NOT NULL
);
CREATE INDEX verification_names ON verifications(identifier);

-- Counters of limited actions. Keys are salted hashes, never an address.
CREATE TABLE limits(key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset INTEGER NOT NULL);

-- Invitations sent to an email address. One per space and address, so sending again replaces the last one.
CREATE TABLE invitations(
  id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id), email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('edit','comment','read')), inviter TEXT NOT NULL REFERENCES people(id),
  expires INTEGER NOT NULL, UNIQUE(workspace, email)
);
CREATE INDEX invited_address ON invitations(email);

-- A connector sign-in now belongs to a session that is not a pass, so the reference to passes has to go.
CREATE TABLE oauth_waiting(
  digest TEXT PRIMARY KEY, session TEXT NOT NULL,
  provider TEXT NOT NULL, origin TEXT NOT NULL, payload TEXT NOT NULL, expires INTEGER NOT NULL,
  UNIQUE(session, provider)
);
INSERT INTO oauth_waiting SELECT digest,session,provider,origin,payload,expires FROM oauth_pending;
DROP TABLE oauth_pending;
ALTER TABLE oauth_waiting RENAME TO oauth_pending;
CREATE INDEX expired_oauth ON oauth_pending(expires);
