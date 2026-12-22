-- Where a work or project stands among its neighbours. The keys sort as text, so moving one writes one row.
-- A work without a key is newer than any with one, and stands on top. A project without one stands last.
ALTER TABLE artifacts ADD COLUMN position TEXT;
ALTER TABLE projects ADD COLUMN position TEXT;
-- Works start in the order the list showed them: the last changed first.
UPDATE artifacts SET position=r.key FROM (SELECT id,printf('%08dV',row_number() OVER (PARTITION BY project ORDER BY updated DESC,rowid DESC)) AS key FROM artifacts) r WHERE r.id=artifacts.id;
-- A deleted work keeps its row until it is restored or cleared away. `deleted` is when, `deletedBy` who.
ALTER TABLE artifacts ADD COLUMN deleted INTEGER;
ALTER TABLE artifacts ADD COLUMN deletedBy TEXT;
CREATE INDEX deleted_artifacts ON artifacts(deleted) WHERE deleted IS NOT NULL;
-- What one person keeps at the top of their own list. Nobody else sees it.
CREATE TABLE pins(
  person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  room TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  position TEXT NOT NULL,
  PRIMARY KEY(person, room)
);
CREATE INDEX room_pins ON pins(room);
