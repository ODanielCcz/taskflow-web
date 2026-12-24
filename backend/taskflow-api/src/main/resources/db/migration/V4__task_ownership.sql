-- Existing rows must be assigned explicitly before enforcing ownership.
ALTER TABLE tasks ADD COLUMN owner_id UUID NOT NULL REFERENCES users(id);

CREATE INDEX tasks_owner_order ON tasks(owner_id, created_at DESC, id);
CREATE INDEX tasks_owner_status_order ON tasks(owner_id, status, created_at DESC, id);
DROP INDEX tasks_order;
DROP INDEX tasks_by_status;
