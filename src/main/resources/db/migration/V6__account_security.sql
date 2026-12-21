ALTER TABLE users ADD COLUMN verified boolean NOT NULL DEFAULT false,
    ADD COLUMN account_role varchar(10) NOT NULL DEFAULT 'USER' CHECK (account_role IN ('USER','ADMIN')),
    ADD COLUMN credential_version bigint NOT NULL DEFAULT 0;
CREATE TABLE account_codes (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose varchar(12) NOT NULL CHECK (purpose IN ('VERIFY','RESET')),
    digest bytea NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY(user_id, purpose)
);
CREATE INDEX account_codes_expiry ON account_codes(expires_at);
CREATE INDEX sessions_user ON refresh_sessions(user_id);
CREATE TABLE security_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    actor uuid,
    event varchar(50) NOT NULL
);
CREATE INDEX security_audit_time ON security_audit(occurred_at);
CREATE TABLE auth_limits (
    bucket text PRIMARY KEY,
    attempts integer NOT NULL,
    expires_at timestamptz NOT NULL
);
