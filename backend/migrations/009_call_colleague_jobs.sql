CREATE TABLE IF NOT EXISTS cc_rate_buckets (
    id varchar(64) PRIMARY KEY, hits integer NOT NULL, expires_at timestamp NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_cc_rate_buckets_expires_at ON cc_rate_buckets(expires_at);
CREATE TABLE IF NOT EXISTS cc_sync_jobs (
    id varchar(64) PRIMARY KEY REFERENCES cc_tenants(id) ON DELETE CASCADE,
    attempts integer NOT NULL DEFAULT 0, due_at timestamp NOT NULL DEFAULT now(), error varchar(120)
);
CREATE INDEX IF NOT EXISTS ix_cc_sync_jobs_due_at ON cc_sync_jobs(due_at);
