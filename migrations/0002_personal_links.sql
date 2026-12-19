CREATE TABLE personal_links(
  room TEXT NOT NULL, person TEXT NOT NULL REFERENCES people(id), name TEXT NOT NULL,
  connection TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  PRIMARY KEY(room,person,name)
);
ALTER TABLE connections ADD COLUMN contract TEXT NOT NULL DEFAULT '{}';
CREATE INDEX team_links ON links(connection);
CREATE INDEX personal_connection ON personal_links(connection);
