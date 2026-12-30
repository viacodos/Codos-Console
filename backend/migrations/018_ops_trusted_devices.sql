CREATE TABLE IF NOT EXISTS ops_trusted_devices (
  digest text PRIMARY KEY,
  staff_id varchar(36) NOT NULL REFERENCES ops_staff(user_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS ops_trusted_devices_staff_idx
  ON ops_trusted_devices (staff_id, expires_at);

DO $$
BEGIN
  EXECUTE 'ALTER TABLE public.ops_trusted_devices ENABLE ROW LEVEL SECURITY';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.ops_trusted_devices FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.ops_trusted_devices FROM authenticated;
  END IF;
END
$$;
