-- One row per person and work. A new mention reopens the row, so ten edits to a sentence do not send ten notices.
CREATE TABLE mentions(
  room TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  times INTEGER NOT NULL, excerpt TEXT NOT NULL, author TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER,
  PRIMARY KEY(room, person)
);
CREATE INDEX mentions_person ON mentions(person, created);
