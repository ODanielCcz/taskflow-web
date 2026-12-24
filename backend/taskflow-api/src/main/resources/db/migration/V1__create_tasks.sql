CREATE TABLE tasks
(
    id          UUID PRIMARY KEY,

    title       TEXT        NOT NULL
        CHECK (char_length(title) BETWEEN 1 AND 150),

    description TEXT,

    status      VARCHAR(16) NOT NULL
        CHECK (status IN ('PENDING', 'COMPLETED')),

    created_at  TIMESTAMPTZ NOT NULL
);

CREATE INDEX tasks_order
    ON tasks (created_at DESC, id);

CREATE INDEX tasks_by_status
    ON tasks (status, created_at DESC, id);