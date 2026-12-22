-- A pending sign-in holds no credential. The token is created when the waiting program collects it.
CREATE TABLE agent_logins(
  digest TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, label TEXT NOT NULL,
  redirect TEXT, challenge TEXT, state TEXT,
  person TEXT REFERENCES people(id), workspace TEXT REFERENCES workspaces(id), expires INTEGER NOT NULL
);
CREATE INDEX expired_agent_logins ON agent_logins(expires);
