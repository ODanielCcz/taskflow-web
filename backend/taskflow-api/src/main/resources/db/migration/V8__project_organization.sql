CREATE TABLE projects (
    id uuid PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name varchar(80) NOT NULL CHECK (btrim(name) <> ''),
    color varchar(7) NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
    icon varchar(24) NOT NULL CHECK (icon ~ '^[A-Za-z0-9_-]{1,24}$'),
    archived boolean NOT NULL DEFAULT false,
    UNIQUE (id, owner_id)
);
CREATE UNIQUE INDEX project_names ON projects(owner_id, lower(name));

-- The composite FK prevents even a direct SQL update from assigning a foreign project.
ALTER TABLE tasks ADD COLUMN project_id uuid,
    ADD CONSTRAINT task_project_owner FOREIGN KEY (project_id, owner_id) REFERENCES projects(id, owner_id);
CREATE INDEX tasks_by_project ON tasks(project_id, created_at DESC, id) WHERE project_id IS NOT NULL;

CREATE TABLE project_members (
    project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role varchar(8) NOT NULL CHECK (role IN ('EDITOR', 'VIEWER')),
    PRIMARY KEY (project_id, user_id)
);
CREATE INDEX member_projects ON project_members(user_id, project_id);

CREATE TABLE project_invitations (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    email varchar(254) NOT NULL CHECK (email=lower(btrim(email)) AND email<>''),
    role varchar(8) NOT NULL CHECK (role IN ('EDITOR', 'VIEWER')),
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
    UNIQUE (project_id, email)
);
CREATE INDEX invitations_by_email ON project_invitations(email, expires_at);

CREATE TABLE task_tags (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name varchar(40) NOT NULL CHECK (btrim(name)<>'' AND strpos(name, ',')=0),
    color varchar(7) NOT NULL DEFAULT '#64748B' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
    UNIQUE (owner_id, name)
);

-- Preserve V5 text[] and its case-sensitive semantics, including trashed tasks.
INSERT INTO task_tags (owner_id, name)
SELECT DISTINCT owner_id, label FROM tasks CROSS JOIN LATERAL unnest(tags) AS label;

CREATE FUNCTION register_task_tags() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO task_tags(owner_id, name)
    SELECT NEW.owner_id, label FROM unnest(NEW.tags) AS label ORDER BY label
    ON CONFLICT (owner_id, name) DO NOTHING;
    RETURN NEW;
END;
$$;
CREATE TRIGGER register_task_tags AFTER INSERT OR UPDATE OF tags ON tasks
    FOR EACH ROW WHEN (cardinality(NEW.tags)>0) EXECUTE FUNCTION register_task_tags();

-- Keep product activity separate from the security audit. Identity is transaction-local.
CREATE TABLE project_activity (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
    task_id uuid REFERENCES tasks(id) ON DELETE CASCADE,
    actor_id uuid DEFAULT nullif(current_setting('taskflow.actor', true), '')::uuid REFERENCES users(id) ON DELETE SET NULL,
    member_id uuid REFERENCES users(id) ON DELETE SET NULL,
    event varchar(32) NOT NULL,
    title text NOT NULL,
    detail text,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX activity_owner ON project_activity(owner_id, id DESC);
CREATE INDEX activity_project ON project_activity(project_id, id DESC);
CREATE INDEX activity_task ON project_activity(task_id, id DESC);
CREATE INDEX activity_actor ON project_activity(actor_id) WHERE actor_id IS NOT NULL;
CREATE INDEX activity_member ON project_activity(member_id) WHERE member_id IS NOT NULL;

CREATE FUNCTION log_project_activity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    kind text;
    note text;
BEGIN
    IF TG_OP='INSERT' THEN
        kind := 'PROJECT_CREATED';
    ELSIF NEW.archived IS DISTINCT FROM OLD.archived THEN
        kind := CASE WHEN NEW.archived THEN 'PROJECT_ARCHIVED' ELSE 'PROJECT_RESTORED' END;
    ELSIF NEW IS DISTINCT FROM OLD THEN
        kind := 'PROJECT_UPDATED';
    ELSE
        RETURN NEW;
    END IF;
    IF TG_OP='UPDATE' AND NEW.name IS DISTINCT FROM OLD.name THEN
        note := OLD.name || ' → ' || NEW.name;
    END IF;
    INSERT INTO project_activity(owner_id, project_id, event, title, detail)
    VALUES (NEW.owner_id, NEW.id, kind, NEW.name, note);
    RETURN NEW;
END;
$$;
CREATE TRIGGER log_project_activity AFTER INSERT OR UPDATE ON projects
    FOR EACH ROW EXECUTE FUNCTION log_project_activity();

CREATE FUNCTION log_task_activity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    kind text;
    note text;
BEGIN
    IF TG_OP='INSERT' THEN
        kind := 'TASK_CREATED';
    ELSIF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
        kind := CASE WHEN NEW.deleted_at IS NULL THEN 'TASK_RESTORED' ELSE 'TASK_TRASHED' END;
    ELSIF NEW.project_id IS DISTINCT FROM OLD.project_id THEN
        kind := 'TASK_REASSIGNED';
    ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
        kind := 'TASK_COMPLETED';
    ELSIF NEW.title IS DISTINCT FROM OLD.title THEN
        kind := 'TASK_UPDATED';
        note := OLD.title || ' → ' || NEW.title;
    ELSIF NEW.due_date IS DISTINCT FROM OLD.due_date THEN
        kind := 'TASK_RESCHEDULED';
        note := coalesce(OLD.due_date::text, 'Sin fecha') || ' → ' || coalesce(NEW.due_date::text, 'Sin fecha');
    ELSIF NEW.priority IS DISTINCT FROM OLD.priority THEN
        kind := 'PRIORITY_CHANGED';
        note := OLD.priority || ' → ' || NEW.priority;
    ELSIF (NEW.description, NEW.tags, NEW.category) IS DISTINCT FROM (OLD.description, OLD.tags, OLD.category) THEN
        kind := 'TASK_UPDATED';
    ELSIF to_jsonb(NEW)->>'recurrence' IS DISTINCT FROM to_jsonb(OLD)->>'recurrence' THEN
        kind := 'RECURRENCE_CHANGED';
    ELSE
        RETURN NEW;
    END IF;
    INSERT INTO project_activity(owner_id, project_id, task_id, event, title, detail)
    VALUES (NEW.owner_id, NEW.project_id, NEW.id, kind, NEW.title, note);
    RETURN NEW;
END;
$$;
CREATE TRIGGER log_task_activity AFTER INSERT OR UPDATE ON tasks
    FOR EACH ROW EXECUTE FUNCTION log_task_activity();

CREATE FUNCTION log_subtask_activity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    kind text;
BEGIN
    IF TG_OP='INSERT' THEN
        kind := 'SUBTASK_ADDED';
    ELSIF TG_OP='DELETE' THEN
        kind := 'SUBTASK_REMOVED';
    ELSIF NEW.done IS DISTINCT FROM OLD.done THEN
        kind := CASE WHEN NEW.done THEN 'SUBTASK_CHECKED' ELSE 'SUBTASK_UNCHECKED' END;
    ELSE
        RETURN NEW;
    END IF;
    INSERT INTO project_activity(owner_id, project_id, task_id, event, title, detail)
    SELECT owner_id, project_id, id, kind, title, coalesce(NEW.title, OLD.title)
    FROM tasks WHERE id=coalesce(NEW.task_id, OLD.task_id);
    RETURN NULL;
END;
$$;
CREATE TRIGGER log_subtask_activity AFTER INSERT OR UPDATE OR DELETE ON subtasks
    FOR EACH ROW EXECUTE FUNCTION log_subtask_activity();

CREATE FUNCTION log_member_activity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    kind text;
BEGIN
    IF TG_OP='INSERT' THEN
        kind := 'MEMBER_JOINED';
    ELSIF TG_OP='DELETE' THEN
        kind := 'MEMBER_LEFT';
    ELSIF NEW.role IS DISTINCT FROM OLD.role THEN
        kind := 'MEMBER_ROLE_CHANGED';
    ELSE
        RETURN NEW;
    END IF;
    -- Store the reference only. Closing the account removes the display name from past events.
    INSERT INTO project_activity(owner_id, project_id, event, title, member_id)
    SELECT p.owner_id, p.id, kind, p.name, u.id
    FROM projects p JOIN users u ON u.id=coalesce(NEW.user_id, OLD.user_id)
    WHERE p.id=coalesce(NEW.project_id, OLD.project_id);
    RETURN NULL;
END;
$$;
CREATE TRIGGER log_member_activity AFTER INSERT OR UPDATE OR DELETE ON project_members
    FOR EACH ROW EXECUTE FUNCTION log_member_activity();

CREATE FUNCTION log_tag_activity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    -- Auto-registering a tag from a task edit is already covered by the task event.
    IF pg_trigger_depth()=1 AND (TG_OP='INSERT' OR NEW IS DISTINCT FROM OLD) THEN
        INSERT INTO project_activity(owner_id, event, title, detail)
        VALUES (NEW.owner_id, CASE WHEN TG_OP='INSERT' THEN 'TAG_CREATED' ELSE 'TAG_UPDATED' END,
            NEW.name, CASE WHEN TG_OP='UPDATE' AND OLD.name<>NEW.name THEN OLD.name || ' → ' || NEW.name END);
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER log_tag_activity AFTER INSERT OR UPDATE ON task_tags
    FOR EACH ROW EXECUTE FUNCTION log_tag_activity();
