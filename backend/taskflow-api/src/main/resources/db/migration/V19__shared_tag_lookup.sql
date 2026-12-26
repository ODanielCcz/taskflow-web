-- Limit the shared catalog to tasks that can contribute a label.
-- Keep the array out of the index. A task may carry twenty long labels.
CREATE INDEX tasks_project_with_tags ON tasks (project_id)
    WHERE project_id IS NOT NULL AND deleted_at IS NULL AND cardinality(tags) > 0;
