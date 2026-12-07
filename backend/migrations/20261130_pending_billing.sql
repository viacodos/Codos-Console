BEGIN;

ALTER TABLE public.user_service_subscriptions
    DROP CONSTRAINT IF EXISTS ck_subscription_status;
ALTER TABLE public.user_service_subscriptions
    DROP CONSTRAINT IF EXISTS user_service_subscriptions_status_check;

UPDATE public.user_service_subscriptions
SET status = 'pending_billing'
WHERE status = 'pending_payment';

ALTER TABLE public.user_service_subscriptions
    ALTER COLUMN status SET DEFAULT 'pending_billing',
    ADD CONSTRAINT ck_subscription_status CHECK (status IN ('active', 'pending_billing'));

CREATE TABLE IF NOT EXISTS public.call_colleague_onboarding_drafts (
    user_id varchar(36) PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    plan varchar(80) NOT NULL,
    configuration json NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
