BEGIN;

CREATE TABLE IF NOT EXISTS public.users (
    id varchar(36) PRIMARY KEY,
    full_name varchar(180) NOT NULL,
    email varchar(320) NOT NULL UNIQUE,
    password_hash varchar(255),
    country varchar(120) NOT NULL DEFAULT '',
    contact_number varchar(40) NOT NULL DEFAULT '',
    auth_provider varchar(16) NOT NULL DEFAULT 'email' CHECK (auth_provider IN ('email', 'google')),
    google_sub varchar(255) UNIQUE,
    master_api_key_prefix varchar(40),
    master_api_key_hash varchar(64),
    role varchar(16) NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    account_status varchar(16) NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended')),
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Existing installations may already have users from the first RBAC rollout.
ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS master_api_key_prefix varchar(40),
    ADD COLUMN IF NOT EXISTS master_api_key_hash varchar(64);

CREATE TABLE IF NOT EXISTS public.user_service_subscriptions (
    id varchar(36) PRIMARY KEY,
    user_id varchar(36) NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    service_type varchar(32) NOT NULL CHECK (service_type IN ('skybeak', 'call_colleague')),
    plan varchar(80) NOT NULL,
    status varchar(24) NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('active', 'pending_payment')),
    api_key_prefix varchar(40),
    api_key_hash varchar(64),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_user_service UNIQUE (user_id, service_type)
);

CREATE INDEX IF NOT EXISTS ix_user_service_subscriptions_user_id ON public.user_service_subscriptions(user_id);
COMMIT;
