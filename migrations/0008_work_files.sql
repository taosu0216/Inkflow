-- Which stored files each work holds, so that a space has one total. The room stays the authority on who may read them.
CREATE TABLE work_files(room TEXT NOT NULL, hash TEXT NOT NULL, bytes INTEGER NOT NULL, PRIMARY KEY(room, hash));
CREATE INDEX works_holding ON work_files(hash);
