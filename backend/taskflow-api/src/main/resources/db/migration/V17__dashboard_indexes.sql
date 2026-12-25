CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- All inputs are text. Unlike the polymorphic forms of concat_ws and array_to_string,
-- this expression is independent of date, numeric or time zone formatting settings.
-- Keep null omission and separators identical to the existing literal search.
CREATE FUNCTION task_search_text(text, text, text, text[]) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT lower(concat_ws(' ', $1, $2, $3, array_to_string($4, ' ')))
$$;
-- Short searches and counts for common terms may examine many documents. Compute the text
-- once per write, including tag renames, without an UPDATE that would bump task versions.
ALTER TABLE tasks ADD COLUMN search_document text
    GENERATED ALWAYS AS (task_search_text(title, description, category, tags)) STORED;
CREATE INDEX tasks_search_document ON tasks USING gin (search_document gin_trgm_ops);

-- The owner path already has tasks_pending_schedule. Its counterpart serves project members.
CREATE INDEX tasks_project_pending_schedule ON tasks (project_id, due_date, created_at DESC, id)
    WHERE project_id IS NOT NULL AND deleted_at IS NULL AND status = 'PENDING' AND due_date IS NOT NULL;

-- Allow counts and calendar totals to read only the index, including for shared projects.
CREATE INDEX tasks_owner_counts ON tasks (owner_id, deleted_at, due_date, status, priority);
CREATE INDEX tasks_project_counts ON tasks (project_id, owner_id, deleted_at, due_date, status, priority)
    WHERE project_id IS NOT NULL;

ANALYZE tasks;
