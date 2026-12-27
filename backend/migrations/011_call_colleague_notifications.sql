ALTER TABLE cc_appointments
    ADD COLUMN IF NOT EXISTS starts_utc timestamp,
    ADD COLUMN IF NOT EXISTS sms_consent_at timestamp,
    ADD COLUMN IF NOT EXISTS confirmation_state varchar(24),
    ADD COLUMN IF NOT EXISTS reminder_state varchar(24);
CREATE INDEX IF NOT EXISTS ix_cc_appointments_starts_utc ON cc_appointments(starts_utc);
UPDATE cc_appointments a SET starts_utc = (a.starts_at AT TIME ZONE t.timezone) AT TIME ZONE 'UTC'
FROM cc_tenants t WHERE a.tenant_id = t.id AND a.starts_utc IS NULL AND a.starts_at IS NOT NULL
AND EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=t.timezone);
