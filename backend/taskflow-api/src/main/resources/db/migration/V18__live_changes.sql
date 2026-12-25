-- PostgreSQL delivers NOTIFY on commit and folds duplicate channel/payload pairs
-- within the transaction. Only the invalidation type and recipient leave the database.
CREATE FUNCTION live_task_audience(owners uuid[], folders uuid[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    -- Acceptance locks the project FOR UPDATE. Order these compatible locks and read
    -- members in a separate statement so a waiting writer sees the newly committed grant.
    PERFORM id FROM projects WHERE id=ANY(folders) ORDER BY id FOR KEY SHARE;
    PERFORM pg_notify('taskflow_live', 'tasks:' || recipient)
    FROM (
        SELECT unnest(owners) AS recipient
        UNION
        SELECT user_id FROM project_members WHERE project_id=ANY(folders)
    ) audience;
END;
$$;

CREATE FUNCTION live_tasks() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    owners uuid[];
    folders uuid[];
BEGIN
    -- Reduce a bulk write to the affected owners and projects before looking up members.
    SELECT array_agg(owner_id), array_agg(project_id) INTO owners, folders
    FROM (SELECT DISTINCT owner_id, project_id FROM changed_tasks) touched;
    IF TG_OP='UPDATE' THEN
        SELECT owners || array_agg(owner_id), folders || array_agg(project_id) INTO owners, folders
        FROM (SELECT DISTINCT owner_id, project_id FROM prior_tasks) previous;
    END IF;
    PERFORM live_task_audience(owners, folders);
    RETURN NULL;
END;
$$;

-- Both images of an UPDATE matter when a task moves, even if one project is null.
CREATE TRIGGER live_tasks_insert AFTER INSERT ON tasks REFERENCING NEW TABLE AS changed_tasks
    FOR EACH STATEMENT EXECUTE FUNCTION live_tasks();
CREATE TRIGGER live_tasks_delete AFTER DELETE ON tasks REFERENCING OLD TABLE AS changed_tasks
    FOR EACH STATEMENT EXECUTE FUNCTION live_tasks();
CREATE TRIGGER live_tasks_update AFTER UPDATE ON tasks REFERENCING OLD TABLE AS prior_tasks NEW TABLE AS changed_tasks
    FOR EACH STATEMENT EXECUTE FUNCTION live_tasks();

CREATE FUNCTION live_subtasks() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    -- If the parent was deleted, its own transition table already covers the change.
    PERFORM live_task_audience(array_agg(owner_id), array_agg(project_id))
    FROM tasks WHERE id IN (OLD.task_id, NEW.task_id);
    RETURN NULL;
END;
$$;
CREATE TRIGGER live_subtasks AFTER INSERT OR UPDATE OR DELETE ON subtasks
    FOR EACH ROW EXECUTE FUNCTION live_subtasks();

CREATE FUNCTION live_projects() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='UPDATE' AND OLD IS NOT DISTINCT FROM NEW THEN RETURN NULL; END IF;
    PERFORM pg_notify('taskflow_live', 'projects:' || recipient)
    FROM (
        SELECT OLD.owner_id AS recipient
        UNION SELECT NEW.owner_id
        UNION SELECT user_id FROM project_members WHERE project_id=NEW.id
        -- A pending invitation displays the name and disappears while archived.
        UNION
        SELECT u.id FROM project_invitations i JOIN users u ON u.email=i.email
        WHERE i.project_id=NEW.id AND i.expires_at>now() AND u.verified AND u.status='ACTIVE'
          AND (NOT OLD.archived OR NOT NEW.archived)
          AND (OLD.archived, OLD.name) IS DISTINCT FROM (NEW.archived, NEW.name)
    ) audience WHERE recipient IS NOT NULL;
    RETURN NULL;
END;
$$;
CREATE TRIGGER live_projects AFTER INSERT OR UPDATE OR DELETE ON projects
    FOR EACH ROW EXECUTE FUNCTION live_projects();

CREATE FUNCTION live_membership() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='UPDATE' AND OLD IS NOT DISTINCT FROM NEW THEN RETURN NULL; END IF;
    -- A departing member must be notified even when the project itself has gone.
    PERFORM pg_notify('taskflow_live', 'access:' || recipient)
    FROM (VALUES (OLD.user_id), (NEW.user_id)) changed(recipient)
    WHERE recipient IS NOT NULL;

    PERFORM pg_notify('taskflow_live', 'projects:' || recipient)
    FROM (
        SELECT owner_id AS recipient FROM projects WHERE id IN (OLD.project_id, NEW.project_id)
        UNION
        SELECT user_id FROM project_members WHERE project_id IN (OLD.project_id, NEW.project_id)
    ) audience;
    RETURN NULL;
END;
$$;
CREATE TRIGGER live_membership AFTER INSERT OR UPDATE OR DELETE ON project_members
    FOR EACH ROW EXECUTE FUNCTION live_membership();

CREATE FUNCTION live_invitations() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    -- Other members of the project cannot see sent or received invitations.
    PERFORM pg_notify('taskflow_live', 'projects:' || recipient)
    FROM (
        SELECT owner_id AS recipient FROM projects WHERE id IN (OLD.project_id, NEW.project_id)
        UNION
        SELECT u.id FROM users u
        WHERE u.email IN (OLD.email, NEW.email) AND u.verified AND u.status='ACTIVE'
    ) audience;
    RETURN NULL;
END;
$$;
CREATE TRIGGER live_invitations AFTER INSERT OR UPDATE OR DELETE ON project_invitations
    FOR EACH ROW EXECUTE FUNCTION live_invitations();

CREATE FUNCTION live_tags() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    -- The task change already covers tags automatically registered by register_task_tags.
    IF pg_trigger_depth()>1 THEN RETURN NULL; END IF;
    PERFORM pg_notify('taskflow_live', 'projects:' || coalesce(NEW.owner_id, OLD.owner_id));
    IF TG_OP='INSERT' THEN RETURN NULL; END IF;
    -- Match the shared catalog before a rename propagates to the task arrays.
    PERFORM pg_notify('taskflow_live', 'projects:' || member)
    FROM (
        SELECT DISTINCT m.user_id AS member FROM tasks t
        JOIN project_members m ON m.project_id=t.project_id
        WHERE t.owner_id=OLD.owner_id AND t.deleted_at IS NULL AND OLD.name=ANY(t.tags)
    ) audience;
    RETURN NULL;
END;
$$;
CREATE TRIGGER live_tags AFTER INSERT OR UPDATE OR DELETE ON task_tags
    FOR EACH ROW EXECUTE FUNCTION live_tags();

CREATE FUNCTION live_users() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='DELETE' OR OLD.credential_version IS DISTINCT FROM NEW.credential_version
       OR (OLD.status='ACTIVE' AND NEW.status='DISABLED') THEN
        PERFORM pg_notify('taskflow_live', 'sessions:' || OLD.id);
    END IF;
    -- Existing invitations first become visible when the address is verified.
    IF TG_OP='UPDATE' AND NOT OLD.verified AND NEW.verified AND NEW.status='ACTIVE' AND EXISTS (
        SELECT FROM project_invitations i JOIN projects p ON p.id=i.project_id
        WHERE i.email=NEW.email AND i.expires_at>now() AND NOT p.archived
    ) THEN
        PERFORM pg_notify('taskflow_live', 'projects:' || NEW.id);
    END IF;
    RETURN NULL;
END;
$$;
CREATE TRIGGER live_users AFTER DELETE OR UPDATE OF credential_version, status, verified ON users
    FOR EACH ROW EXECUTE FUNCTION live_users();
