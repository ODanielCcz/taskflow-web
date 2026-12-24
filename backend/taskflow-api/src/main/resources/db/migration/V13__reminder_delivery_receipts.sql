-- The service keeps one delivery identity across retries. An omission is final even
-- though the public email_status must remain NULL for a skipped notification.
ALTER TABLE task_reminders
    ADD COLUMN email_delivery_id uuid,
    ADD COLUMN email_finalized boolean NOT NULL DEFAULT false;

UPDATE task_reminders SET email_finalized=true WHERE email_status IN ('SENT','FAILED');

-- V12 used the reminder UUID for its Message-ID. Bind only active attempts.
-- An older CLAIMED without evidence of such an attempt must remain unclaimable.
UPDATE task_reminders r SET email_delivery_id=r.id
FROM notification_delivery d
WHERE r.email_status='CLAIMED' AND d.reminder_id=r.id
  AND d.state IN ('RETRY','RESERVED','SENDING') AND d.attempts>0;

ALTER TABLE task_reminders ADD CONSTRAINT reminder_delivery_state CHECK (
    email_delivery_id IS NULL OR email_finalized = (email_status IS DISTINCT FROM 'CLAIMED')
);

-- Covers both explicit replacements and automatic moves by refresh_task_reminders.
CREATE FUNCTION reset_reminder_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.email_status := NULL;
    NEW.email_delivery_id := NULL;
    NEW.email_finalized := false;
    RETURN NEW;
END $$;

CREATE TRIGGER reminder_delivery_reset BEFORE UPDATE OF id ON task_reminders
    FOR EACH ROW WHEN (OLD.id <> NEW.id) EXECUTE FUNCTION reset_reminder_delivery();
