CREATE TABLE IF NOT EXISTS ops_staff_invites (
    id varchar(36) PRIMARY KEY,
    email varchar(320) NOT NULL,
    permission text NOT NULL CHECK (permission IN ('owner','finance','support','viewer')),
    inviter varchar(36) NOT NULL REFERENCES users(id),
    token_digest varchar(64) NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    accepted_at timestamptz,
    revoked_at timestamptz
);
