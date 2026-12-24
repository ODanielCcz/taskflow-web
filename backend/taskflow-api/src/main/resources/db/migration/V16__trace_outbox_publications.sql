-- Leave existing events untouched. The local transaction setting expires at commit or rollback.
ALTER TABLE task_event_outbox ADD COLUMN trace_parent varchar(55)
    CHECK (trace_parent ~ '^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$');

ALTER TABLE task_event_outbox ALTER COLUMN trace_parent
    SET DEFAULT NULLIF(current_setting('taskflow.traceparent', true), '');
