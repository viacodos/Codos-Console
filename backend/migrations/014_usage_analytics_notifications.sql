-- Milestone 1: Usage & Analytics notification preferences, alert states,
-- delivery queue, account email verification tokens, and analytics indexes.

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS verified_email VARCHAR(320);

CREATE TABLE IF NOT EXISTS usage_notification_preferences (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    service VARCHAR(24) NOT NULL CHECK (service IN ('voice', 'skybeak', 'marketplace')),
    dashboard_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    threshold_type VARCHAR(16) NOT NULL CHECK (threshold_type IN ('percent', 'absolute')),
    warning_threshold BIGINT NOT NULL,
    critical_threshold BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_usage_notif_pref_user_service UNIQUE (user_id, service),
    CONSTRAINT ck_usage_notif_pref_thresholds CHECK (
        warning_threshold > 0 AND critical_threshold > 0 AND critical_threshold < warning_threshold
    ),
    CONSTRAINT ck_usage_notif_pref_percent_max CHECK (
        threshold_type != 'percent' OR warning_threshold <= 100
    ),
    CONSTRAINT ck_usage_notif_pref_marketplace_abs CHECK (
        service != 'marketplace' OR threshold_type = 'absolute'
    )
);

CREATE TABLE IF NOT EXISTS usage_alert_states (
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    service VARCHAR(24) NOT NULL CHECK (service IN ('voice', 'skybeak', 'marketplace')),
    severity VARCHAR(16) NOT NULL DEFAULT 'ok' CHECK (severity IN ('ok', 'warning', 'critical', 'exhausted')),
    cycle_id VARCHAR(36) NOT NULL,
    evaluated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    transitioned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, service)
);

CREATE TABLE IF NOT EXISTS usage_notification_deliveries (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    service VARCHAR(24) NOT NULL CHECK (service IN ('voice', 'skybeak', 'marketplace')),
    cycle_id VARCHAR(36) NOT NULL,
    severity VARCHAR(16) NOT NULL CHECK (severity IN ('warning', 'critical', 'exhausted')),
    status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'claimed', 'sent', 'failed', 'cancelled')),
    attempts INTEGER NOT NULL DEFAULT 0,
    next_retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    claimed_at TIMESTAMPTZ,
    sent_at TIMESTAMPTZ,
    message_id VARCHAR(255) NOT NULL,
    failure_reason VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_usage_notif_delivery_cycle_sev UNIQUE (user_id, service, cycle_id, severity)
);

CREATE TABLE IF NOT EXISTS user_email_verifications (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email VARCHAR(320) NOT NULL,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_cc_call_logs_tenant_created ON cc_call_logs (tenant_id, created_at);
CREATE INDEX IF NOT EXISTS ix_usage_logs_user_created ON usage_logs (user_id, created_at);
CREATE INDEX IF NOT EXISTS ix_gateway_usage_customer_created ON gateway_usage_logs (customer_key_id, created_at);
CREATE INDEX IF NOT EXISTS ix_usage_deliveries_status_retry ON usage_notification_deliveries (status, next_retry_at);
CREATE INDEX IF NOT EXISTS ix_user_email_verifications_user ON user_email_verifications (user_id, expires_at);
CREATE INDEX IF NOT EXISTS ix_usage_notif_pref_user ON usage_notification_preferences (user_id);
CREATE INDEX IF NOT EXISTS ix_usage_notif_delivery_user ON usage_notification_deliveries (user_id);
