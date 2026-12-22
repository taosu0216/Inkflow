-- When a disconnected account could not yet be removed at its source. It works no longer and is asked again.
ALTER TABLE services ADD COLUMN closing INTEGER NOT NULL DEFAULT 0;
-- A temporary account merged into another keeps its token at the gateway: `holder` says whose token uses an
-- account or a sign-in, `heir` who the token's accounts went to, so that erasing that person removes them.
ALTER TABLE gateway_accounts ADD COLUMN holder TEXT;
ALTER TABLE gateway_signins ADD COLUMN holder TEXT;
ALTER TABLE gateway_people ADD COLUMN heir TEXT;
