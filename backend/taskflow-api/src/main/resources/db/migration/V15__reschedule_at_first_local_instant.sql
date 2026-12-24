-- Match LocalDateTime.atZone when a local time occurs twice. PostgreSQL usually chooses
-- the later instant. Check the previous day's offset without assuming a one-hour shift.
CREATE FUNCTION shifted_reminder(instant timestamptz, zone_name text, days integer)
    RETURNS timestamptz LANGUAGE sql STABLE STRICT AS $$
    WITH target AS (
        SELECT (instant AT TIME ZONE zone_name) + days * interval '1 day' AS local_time
    ), candidates AS (
        SELECT local_time,
               local_time AT TIME ZONE zone_name AS resolved,
               ((local_time - interval '1 day') AT TIME ZONE zone_name) + interval '24 hours' AS alternative
        FROM target
    )
    SELECT CASE WHEN alternative < resolved AND (alternative AT TIME ZONE zone_name) = local_time
                THEN alternative ELSE resolved END
    FROM candidates
$$;

CREATE OR REPLACE FUNCTION refresh_task_reminders() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    checked_at timestamptz;
    delta integer;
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
        delta := NEW.due_date - OLD.due_date;
        DELETE FROM task_reminders WHERE task_id = NEW.id AND
            (delta IS NULL OR email_status IS NOT NULL OR remind_at <= checked_at OR
                shifted_reminder(remind_at, time_zone, delta) <= checked_at);
        UPDATE task_reminders SET id = gen_random_uuid(),
            remind_at = shifted_reminder(remind_at, time_zone, delta)
            WHERE task_id = NEW.id;
    END IF;
    RETURN NEW;
END $$;
