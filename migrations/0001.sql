CREATE TABLE people(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, active TEXT NOT NULL,
  created INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE workspaces(id TEXT PRIMARY KEY, name TEXT NOT NULL, created INTEGER NOT NULL DEFAULT (unixepoch()));
CREATE TABLE members(
  workspace TEXT NOT NULL REFERENCES workspaces(id), person TEXT NOT NULL REFERENCES people(id),
  role TEXT NOT NULL CHECK (role IN ('owner','edit','comment','read')),
  PRIMARY KEY(workspace, person)
);
CREATE INDEX my_spaces ON members(person);
CREATE TABLE projects(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, workspace TEXT NOT NULL REFERENCES workspaces(id),
  created INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX workspace_projects ON projects(workspace);
CREATE TABLE artifacts(
  id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), title TEXT NOT NULL,
  kind TEXT NOT NULL, revision INTEGER NOT NULL, publication INTEGER, updated TEXT NOT NULL
);
CREATE INDEX project_artifacts ON artifacts(project, updated DESC);
CREATE TABLE passes(
  id TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE, person TEXT NOT NULL REFERENCES people(id),
  workspace TEXT REFERENCES workspaces(id), purpose TEXT NOT NULL, label TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX account_passes ON passes(person, purpose);
CREATE INDEX expired_passes ON passes(expires);
CREATE TABLE connections(
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES people(id), workspace TEXT REFERENCES workspaces(id),
  name TEXT NOT NULL, description TEXT NOT NULL, config TEXT NOT NULL, created INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX connection_names ON connections(COALESCE(workspace, owner), name);
CREATE TABLE links(
  room TEXT NOT NULL, name TEXT NOT NULL, connection TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  audience TEXT NOT NULL CHECK(audience IN ('personal','team','public')), PRIMARY KEY(room, name)
);
CREATE TABLE activity(
  id TEXT PRIMARY KEY, connection TEXT NOT NULL, room TEXT NOT NULL, actor TEXT, action TEXT NOT NULL,
  status INTEGER NOT NULL, created INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX by_connection ON activity(connection, created DESC);
