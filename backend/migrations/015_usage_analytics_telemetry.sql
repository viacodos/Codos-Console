-- Milestone 2: Additive non-billing-altering telemetry for Usage & Analytics.

-- 1. Voice call direction, timestamps, and transfer outcome telemetry (nullable; preserves unknown).
ALTER TABLE cc_call_logs
    ADD COLUMN IF NOT EXISTS direction VARCHAR(16),
    ADD COLUMN IF NOT EXISTS started_at TIMESTAMP WITHOUT TIME ZONE,
    ADD COLUMN IF NOT EXISTS answered_at TIMESTAMP WITHOUT TIME ZONE,
    ADD COLUMN IF NOT EXISTS ended_at TIMESTAMP WITHOUT TIME ZONE,
    ADD COLUMN IF NOT EXISTS end_reason VARCHAR(80),
    ADD COLUMN IF NOT EXISTS transfer_attempted BOOLEAN,
    ADD COLUMN IF NOT EXISTS transfer_completed BOOLEAN,
    ADD COLUMN IF NOT EXISTS outcome_source VARCHAR(32);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ck_cc_call_logs_direction'
    ) THEN
        ALTER TABLE cc_call_logs
            ADD CONSTRAINT ck_cc_call_logs_direction
            CHECK (direction IS NULL OR direction IN ('inbound', 'outbound'));
    END IF;
END $$;

-- 2. SkyBeak shared request_id and separate failure log table.
ALTER TABLE usage_logs
    ADD COLUMN IF NOT EXISTS request_id VARCHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS uq_usage_logs_request_id
    ON usage_logs (request_id)
    WHERE request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS skybeak_failure_logs (
    id VARCHAR(36) PRIMARY KEY,
    request_id VARCHAR(64) NOT NULL UNIQUE,
    user_id VARCHAR(128) NOT NULL,
    configured_model_id VARCHAR(36),
    channel VARCHAR(16) NOT NULL CHECK (channel IN ('web_chat', 'external_api')),
    error_category VARCHAR(48) NOT NULL,
    status_code INTEGER NOT NULL,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT (now() AT TIME ZONE 'utc')
);

CREATE INDEX IF NOT EXISTS ix_skybeak_failure_logs_user_created
    ON skybeak_failure_logs (user_id, created_at);

-- 3. Gateway shared request_id and separate local rejection log table.
ALTER TABLE gateway_usage_logs
    ADD COLUMN IF NOT EXISTS request_id VARCHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS uq_gateway_usage_request_id
    ON gateway_usage_logs (request_id)
    WHERE request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS gateway_rejection_logs (
    id VARCHAR(36) PRIMARY KEY,
    request_id VARCHAR(64) NOT NULL UNIQUE,
    user_id VARCHAR(128) NOT NULL,
    customer_key_id VARCHAR(36),
    product_id VARCHAR(36),
    rejection_category VARCHAR(48) NOT NULL,
    status_code INTEGER NOT NULL,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT (now() AT TIME ZONE 'utc')
);

CREATE INDEX IF NOT EXISTS ix_gateway_rejection_logs_user_created
    ON gateway_rejection_logs (user_id, created_at);

-- 4. Metric tracking coverage metadata.
CREATE TABLE IF NOT EXISTS analytics_metric_coverage (
    metric_key VARCHAR(64) PRIMARY KEY,
    tracking_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    known_gaps JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO analytics_metric_coverage (metric_key, tracking_started_at, known_gaps, updated_at)
VALUES
    ('voice_direction', now(), '[]'::jsonb, now()),
    ('skybeak_failures', now(), '[]'::jsonb, now()),
    ('gateway_rejections', now(), '[]'::jsonb, now())
ON CONFLICT (metric_key) DO NOTHING;
