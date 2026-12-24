-- Owned by task. Events must survive deletion of a task or a reminder.
-- Identity gives causal order within a locked task. event_id is the portable deduplication key.
CREATE TABLE task_event_outbox (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    schema_version smallint NOT NULL DEFAULT 1 CHECK (schema_version = 1),
    kind text NOT NULL CHECK (kind IN ('TASK_COMPLETED','REMINDER_SCHEDULED','REMINDER_CANCELLED')),
    task_id uuid NOT NULL,
    reminder_id uuid,
    due_at timestamptz,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    token uuid,
    published_at timestamptz,
    failed_at timestamptz,
    CHECK ((kind = 'TASK_COMPLETED') = (reminder_id IS NULL)),
    CHECK ((kind = 'REMINDER_SCHEDULED') = (due_at IS NOT NULL)),
    CHECK (published_at IS NULL OR failed_at IS NULL)
);
CREATE INDEX task_outbox_ready ON task_event_outbox(available_at, id)
    WHERE published_at IS NULL AND failed_at IS NULL;
CREATE INDEX task_outbox_order ON task_event_outbox(task_id, id)
    WHERE published_at IS NULL AND failed_at IS NULL;
CREATE UNIQUE INDEX task_completed_once ON task_event_outbox(task_id) WHERE kind='TASK_COMPLETED';

-- V10 also moves and cancels reminders in triggers, outside the scheduling use case.
-- A substitution has a new id. A status change alone must never request another message.
CREATE FUNCTION capture_reminder_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.id <> NEW.id) THEN
        INSERT INTO task_event_outbox(kind,task_id,reminder_id)
            VALUES ('REMINDER_CANCELLED',OLD.task_id,OLD.id);
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    IF NEW.email_status IS NULL AND
       (TG_OP = 'INSERT' OR OLD.id <> NEW.id OR OLD.remind_at <> NEW.remind_at) THEN
        INSERT INTO task_event_outbox(kind,task_id,reminder_id,due_at)
            VALUES ('REMINDER_SCHEDULED',NEW.task_id,NEW.id,NEW.remind_at);
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER reminder_event AFTER INSERT OR UPDATE OF id, remind_at OR DELETE ON task_reminders
    FOR EACH ROW EXECUTE FUNCTION capture_reminder_event();

CREATE OR REPLACE FUNCTION refresh_task_reminders() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    checked_at timestamptz;
BEGIN
    IF NEW.status = 'COMPLETED' OR NEW.deleted_at IS NOT NULL THEN
        DELETE FROM task_reminders WHERE task_id = NEW.id;
        RETURN NEW;
    END IF;
    IF NEW.project_id IS DISTINCT FROM OLD.project_id THEN
        DELETE FROM task_reminders WHERE task_id = NEW.id AND user_id <> NEW.owner_id;
    END IF;
    IF OLD.due_date IS NOT NULL AND NEW.due_date IS DISTINCT FROM OLD.due_date THEN
        -- A transaction may have waited for an edit or an in-flight delivery past its due time.
        PERFORM id FROM task_reminders WHERE task_id = NEW.id ORDER BY id FOR UPDATE;
        checked_at := clock_timestamp();
        DELETE FROM task_reminders WHERE task_id = NEW.id AND
            (NEW.due_date IS NULL OR email_status IS NOT NULL OR remind_at <= checked_at OR
                ((remind_at AT TIME ZONE time_zone) + (NEW.due_date - OLD.due_date) * interval '1 day')
                    AT TIME ZONE time_zone <= checked_at);
        UPDATE task_reminders SET id = gen_random_uuid(),
            remind_at = ((remind_at AT TIME ZONE time_zone) + (NEW.due_date - OLD.due_date) * interval '1 day')
                AT TIME ZONE time_zone
            WHERE task_id = NEW.id;
    END IF;
    RETURN NEW;
END $$;

-- A historical CLAIMED may already have reached SMTP. Never enqueue it again.
INSERT INTO task_event_outbox(kind,task_id,reminder_id,due_at)
    SELECT 'REMINDER_SCHEDULED', task_id, id, remind_at
    FROM task_reminders
    WHERE email_status IS NULL AND remind_at >= now() - interval '15 minutes';
