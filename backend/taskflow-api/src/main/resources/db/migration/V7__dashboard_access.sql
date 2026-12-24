CREATE INDEX tasks_pending_schedule ON tasks(owner_id, due_date, created_at DESC, id)
    WHERE deleted_at IS NULL AND status = 'PENDING' AND due_date IS NOT NULL;
CREATE INDEX tasks_active_priority ON tasks(owner_id, priority, created_at DESC, id)
    WHERE deleted_at IS NULL;
