-- Billing writes opening_tokens with a UTC cutoff. Usage from that instant
-- onward is deducted on read. prepaid_cents is the current net USD balance.
CREATE TABLE IF NOT EXISTS service_balances (
    user_id VARCHAR(36) PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    opening_tokens BIGINT CHECK (opening_tokens >= 0),
    tokens_as_of TIMESTAMP WITHOUT TIME ZONE,
    prepaid_cents BIGINT CHECK (prepaid_cents >= 0),
    CHECK (opening_tokens IS NULL OR tokens_as_of IS NOT NULL)
);
