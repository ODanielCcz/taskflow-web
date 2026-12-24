-- The notification module owns these tables. Only opaque identifiers cross the module boundary.
CREATE TABLE notification_inbox (
    event_id uuid PRIMARY KEY,
    received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX notification_inbox_age ON notification_inbox(received_at);

CREATE TABLE notification_delivery (
    reminder_id uuid PRIMARY KEY,
    task_id uuid NOT NULL,
    due_at timestamptz NOT NULL,
    next_attempt_at timestamptz NOT NULL,
    state text NOT NULL DEFAULT 'PENDING' CHECK (state IN (
        'PENDING','RESERVED','SENDING','RETRY','SENT','FAILED','UNKNOWN','SKIPPED','CANCELLED'
    )),
    attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
    token uuid,
    lease_until timestamptz,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK ((state IN ('RESERVED','SENDING')) = (token IS NOT NULL)),
    CHECK ((token IS NULL) = (lease_until IS NULL))
);
CREATE INDEX notification_due ON notification_delivery(next_attempt_at, reminder_id)
    WHERE state IN ('PENDING','RETRY');
CREATE INDEX notification_expiry ON notification_delivery(due_at)
    WHERE state IN ('PENDING','RETRY','RESERVED');
CREATE INDEX notification_lease ON notification_delivery(lease_until)
    WHERE state IN ('RESERVED','SENDING');
CREATE INDEX notification_task ON notification_delivery(task_id)
    WHERE state IN ('PENDING','RETRY','RESERVED');
CREATE INDEX notification_retention ON notification_delivery(updated_at)
    WHERE state IN ('SENT','FAILED','SKIPPED','CANCELLED');
