ALTER TABLE tasks
    ADD COLUMN priority varchar(8) NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW','NORMAL','HIGH')),
    ADD COLUMN due_date date,
    ADD COLUMN category varchar(60),
    ADD COLUMN tags text[] NOT NULL DEFAULT '{}',
    ADD COLUMN deleted_at timestamptz;

CREATE INDEX task_schedule ON tasks(owner_id, due_date) WHERE deleted_at IS NULL;
CREATE INDEX task_trash ON tasks(owner_id, deleted_at DESC) WHERE deleted_at IS NOT NULL;
CREATE TABLE subtasks (
    id uuid PRIMARY KEY,
    task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    title varchar(150) NOT NULL CHECK (trim(title) <> ''),
    done boolean NOT NULL DEFAULT false
);
CREATE INDEX subtask_parent ON subtasks(task_id);
