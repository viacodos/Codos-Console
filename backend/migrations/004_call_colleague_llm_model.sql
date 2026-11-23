-- CallColleague.ai: Per-tenant LLM provider & model configuration.
-- Additive & idempotent. Touches only cc_tenants.

ALTER TABLE public.cc_tenants ADD COLUMN IF NOT EXISTS llm_provider VARCHAR(32) NOT NULL DEFAULT 'openai';
ALTER TABLE public.cc_tenants ADD COLUMN IF NOT EXISTS llm_model VARCHAR(80) NOT NULL DEFAULT 'gpt-4o-mini';
