-- No account data, email addresses, task titles or references to the API database.
CREATE TABLE notification_inbox (
    event_id uuid PRIMARY KEY,
    cancelled_reminder uuid,
    completed_task uuid,
    received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX notification_inbox_age ON notification_inbox(received_at);
CREATE INDEX notification_cancelled ON notification_inbox(cancelled_reminder) WHERE cancelled_reminder IS NOT NULL;
CREATE INDEX notification_completed ON notification_inbox(completed_task) WHERE completed_task IS NOT NULL;

CREATE TABLE notification_delivery (
    reminder_id uuid PRIMARY KEY,
    delivery_id uuid NOT NULL DEFAULT gen_random_uuid(),
    event_sequence bigint NOT NULL DEFAULT 0,
    authorization_started boolean NOT NULL DEFAULT false,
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

CREATE TABLE notification_receipt_outbox (
    reminder_id uuid PRIMARY KEY REFERENCES notification_delivery(reminder_id),
    delivery_id uuid NOT NULL,
    result text NOT NULL CHECK (result IN ('SENT','FAILED','OMITTED')),
    attempts integer NOT NULL DEFAULT 0,
    available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    token uuid,
    failed_at timestamptz
);
CREATE INDEX receipt_ready ON notification_receipt_outbox(available_at, reminder_id)
    WHERE failed_at IS NULL;

-- SMTP and the receipt are independent. An interrupted API call must never return a delivery to SMTP.
CREATE FUNCTION record_terminal_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.state <> OLD.state AND (
        NEW.state IN ('SENT','FAILED','UNKNOWN') OR
        (NEW.state IN ('SKIPPED','CANCELLED') AND NEW.authorization_started)
    ) THEN
        INSERT INTO notification_receipt_outbox(reminder_id,delivery_id,result)
        VALUES (NEW.reminder_id,NEW.delivery_id,CASE
            WHEN NEW.state='SENT' THEN 'SENT'
            WHEN NEW.state IN ('SKIPPED','CANCELLED') THEN 'OMITTED'
            ELSE 'FAILED' END);
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER receipt_after_transition AFTER UPDATE OF state ON notification_delivery
    FOR EACH ROW EXECUTE FUNCTION record_terminal_receipt();
