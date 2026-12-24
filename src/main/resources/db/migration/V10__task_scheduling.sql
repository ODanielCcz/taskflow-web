ALTER TABLE tasks
    ADD COLUMN version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    ADD COLUMN recurrence text CHECK (recurrence IN ('DAILY','WEEKLY','MONTHLY')),
    ADD COLUMN recurrence_anchor smallint CHECK (recurrence_anchor BETWEEN 1 AND 31),
    ADD COLUMN occurrence_of uuid UNIQUE REFERENCES tasks(id) ON DELETE SET NULL,
    ADD CONSTRAINT task_recurs_with_date CHECK (recurrence IS NULL OR due_date IS NOT NULL),
    ADD CONSTRAINT monthly_anchor CHECK ((recurrence IS NOT DISTINCT FROM 'MONTHLY') = (recurrence_anchor IS NOT NULL));

CREATE FUNCTION bump_task_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.version := OLD.version + 1;
    RETURN NEW;
END $$;
CREATE TRIGGER version_task BEFORE UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION bump_task_version();

-- A key belongs to its author, who may differ from the owner of a shared task.
CREATE TABLE task_creations (
    actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_key uuid NOT NULL,
    task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
    fingerprint bytea NOT NULL,
    PRIMARY KEY(actor_id, request_key)
);
CREATE INDEX task_creation_task ON task_creations(task_id);

-- One personal reminder per task. A replacement has a new identity so an old tab cannot dismiss it.
CREATE TABLE task_reminders (
    id uuid PRIMARY KEY,
    task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    remind_at timestamptz NOT NULL,
    time_zone text NOT NULL,
    email_status text CHECK (email_status IN ('CLAIMED','SENT','FAILED')),
    UNIQUE(task_id, user_id)
);
CREATE INDEX reminders_inbox ON task_reminders(user_id, remind_at);
CREATE INDEX reminders_email ON task_reminders(remind_at) WHERE email_status IS NULL;

CREATE FUNCTION refresh_task_reminders() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status = 'COMPLETED' OR NEW.deleted_at IS NOT NULL THEN
        DELETE FROM task_reminders WHERE task_id = NEW.id;
        RETURN NEW;
    END IF;
    IF NEW.project_id IS DISTINCT FROM OLD.project_id THEN
        DELETE FROM task_reminders WHERE task_id = NEW.id AND user_id <> NEW.owner_id;
    END IF;
    IF OLD.due_date IS NOT NULL AND NEW.due_date IS DISTINCT FROM OLD.due_date THEN
        -- Preserve local time across DST changes. Expired and cancelled alerts never reappear.
        DELETE FROM task_reminders WHERE task_id = NEW.id AND
            (NEW.due_date IS NULL OR remind_at <= now() OR
                ((remind_at AT TIME ZONE time_zone) + (NEW.due_date - OLD.due_date) * interval '1 day')
                    AT TIME ZONE time_zone <= now());
        UPDATE task_reminders SET id = gen_random_uuid(),
            remind_at = ((remind_at AT TIME ZONE time_zone) + (NEW.due_date - OLD.due_date) * interval '1 day')
                AT TIME ZONE time_zone
            WHERE task_id = NEW.id;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER plan_reminders AFTER UPDATE OF status, deleted_at, due_date, project_id ON tasks
    FOR EACH ROW EXECUTE FUNCTION refresh_task_reminders();

CREATE FUNCTION cancel_member_reminders() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM task_reminders r USING tasks t WHERE t.id = r.task_id
        AND t.project_id = OLD.project_id AND r.user_id = OLD.user_id;
    RETURN OLD;
END $$;
CREATE TRIGGER member_reminders AFTER DELETE ON project_members
    FOR EACH ROW EXECUTE FUNCTION cancel_member_reminders();
