CREATE TABLE refresh_sessions
(
    id           UUID PRIMARY KEY,

    user_id      UUID        NOT NULL
        REFERENCES users (id)
            ON DELETE CASCADE,

    current_hash BYTEA       NOT NULL,

    expires_at   TIMESTAMPTZ NOT NULL
);

CREATE TABLE refresh_history
(
    token_hash BYTEA PRIMARY KEY,

    session_id UUID NOT NULL
        REFERENCES refresh_sessions (id)
            ON DELETE CASCADE
);

CREATE INDEX refresh_history_session_idx
    ON refresh_history (session_id);

CREATE INDEX refresh_expiry_idx
    ON refresh_sessions (expires_at);