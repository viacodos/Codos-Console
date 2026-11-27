-- =============================================================================
-- Migration 006: Persist custom_industry for Custom Business tenants
-- =============================================================================

ALTER TABLE public.cc_tenants
    ADD COLUMN IF NOT EXISTS custom_industry VARCHAR(120);
