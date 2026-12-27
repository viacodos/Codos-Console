CREATE TABLE IF NOT EXISTS ops_staff (
 user_id varchar(36) PRIMARY KEY REFERENCES users(id),
 permission text NOT NULL CHECK(permission IN ('owner','finance','support','viewer')),
 secret text NOT NULL, recovery jsonb NOT NULL, last_step bigint DEFAULT 0 NOT NULL
);
CREATE TABLE IF NOT EXISTS ops_sessions (
 digest text PRIMARY KEY, staff_id varchar(36) NOT NULL REFERENCES ops_staff(user_id) ON DELETE CASCADE,
 created_at timestamptz DEFAULT now(), touched timestamptz DEFAULT now(), verified timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ops_events (
 id bigserial PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(),
 actor text NOT NULL, action text NOT NULL, customer text, service text,
 cents bigint CHECK(cents>=0), units bigint, source text, reference text, reason text,
 request_id text UNIQUE, related bigint REFERENCES ops_events(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ops_receipt ON ops_events(source,lower(reference))
 WHERE action IN ('payment','topup','refund','expense') AND cents>0;
CREATE INDEX IF NOT EXISTS ops_history ON ops_events(customer,created_at);
CREATE INDEX IF NOT EXISTS ops_audit ON ops_events(action,created_at);
CREATE OR REPLACE FUNCTION ops_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Operations history is append-only'; END $$;
DROP TRIGGER IF EXISTS ops_immutable ON ops_events;
CREATE TRIGGER ops_immutable BEFORE DELETE OR UPDATE ON ops_events FOR EACH ROW EXECUTE FUNCTION ops_immutable();
