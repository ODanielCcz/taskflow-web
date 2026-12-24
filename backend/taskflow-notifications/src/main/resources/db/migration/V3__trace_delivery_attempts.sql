-- An in-flight or imported reminder can start a new trace when claimed by a worker.
ALTER TABLE notification_delivery ADD COLUMN trace_parent varchar(55)
    CHECK (trace_parent ~ '^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$');
