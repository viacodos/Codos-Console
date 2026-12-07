-- =============================================================================
-- Migration 007: Server-side per-customer monthly usage & minute recharge ledger
-- =============================================================================

ALTER TABLE public.cc_tenants
    ADD COLUMN IF NOT EXISTS recharge_minutes_balance INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS billing_cycle_anchor TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW();

ALTER TABLE public.cc_call_logs
    ADD COLUMN IF NOT EXISTS duration_seconds INTEGER NOT NULL DEFAULT 60,
    ADD COLUMN IF NOT EXISTS billed_minutes INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS estimated_cost_usd NUMERIC(10, 4) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.cc_minute_recharges (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL REFERENCES public.cc_tenants(id) ON DELETE CASCADE,
    pack_id VARCHAR(40) NOT NULL,
    pack_name VARCHAR(120) NOT NULL,
    minutes INTEGER NOT NULL,
    price_usd NUMERIC(10, 2) NOT NULL DEFAULT 0,
    expires_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cc_minute_recharges_tenant_id
    ON public.cc_minute_recharges (tenant_id);
