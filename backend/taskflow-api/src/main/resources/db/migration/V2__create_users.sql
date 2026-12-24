CREATE TABLE users
(
    id            UUID PRIMARY KEY,

    name          VARCHAR(80)  NOT NULL
        CHECK (btrim(name) <> ''),

    email         VARCHAR(254) NOT NULL UNIQUE
        CHECK (email = lower(btrim(email))),

    password_hash TEXT         NOT NULL,

    status        VARCHAR(12)  NOT NULL
        CHECK (status IN ('ACTIVE', 'DISABLED')),

    created_at    TIMESTAMPTZ  NOT NULL
);