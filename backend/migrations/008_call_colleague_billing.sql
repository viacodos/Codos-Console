CREATE TABLE IF NOT EXISTS cc_quota_pauses (
    id varchar(128) PRIMARY KEY REFERENCES cc_tenants(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS cc_billing_events (
    id varchar(160) PRIMARY KEY,
    owner varchar(128) NOT NULL,
    kind varchar(80) NOT NULL,
    reference varchar(128) NOT NULL,
    occurred_at timestamp NOT NULL,
    period_start timestamp,
    period_end timestamp
);
CREATE INDEX IF NOT EXISTS ix_cc_billing_events_owner ON cc_billing_events(owner);
CREATE TABLE IF NOT EXISTS cc_archived_usage (
    id varchar(64) PRIMARY KEY, owner varchar(128) NOT NULL, agent_id varchar(64) NOT NULL,
    minutes integer NOT NULL, created_at timestamp NOT NULL, expires_at timestamp
);
CREATE INDEX IF NOT EXISTS ix_cc_archived_usage_owner ON cc_archived_usage(owner);
