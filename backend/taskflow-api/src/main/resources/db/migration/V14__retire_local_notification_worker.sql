-- V12 is immutable. Preserve its snapshot for reconciliation without exposing
-- the old tables on the API search path. A fresh install has no work to copy.
SET LOCAL TIME ZONE 'UTC';
LOCK TABLE notification_delivery, notification_inbox IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE
    expected text;
    verified boolean;
BEGIN
    IF to_regclass('taskflow_transfer.pair') IS NOT NULL THEN
        SELECT ready,fingerprint INTO STRICT verified,expected FROM taskflow_transfer.pair;
        IF NOT verified THEN
            RAISE EXCEPTION 'The notification transfer is incomplete. Resume infrastructure/dev/transfer.mjs';
        END IF;
    END IF;
    IF expected IS NOT NULL THEN
        IF to_regclass('taskflow_transfer.snapshot') IS NULL THEN
            RAISE EXCEPTION 'Missing V12 source snapshot';
        END IF;
        IF expected IS DISTINCT FROM (SELECT fingerprint FROM taskflow_transfer.snapshot) THEN
            RAISE EXCEPTION 'V12 source rows have changed since transfer';
        END IF;
    ELSIF EXISTS (SELECT FROM notification_delivery) OR EXISTS (SELECT FROM notification_inbox)
          OR to_regclass('taskflow_transfer.snapshot') IS NOT NULL THEN
        RAISE EXCEPTION 'Stop V12 writers, back up both databases and run infrastructure/dev/transfer.mjs first';
    END IF;
END $$;

CREATE SCHEMA taskflow_v12;
ALTER TABLE notification_delivery SET SCHEMA taskflow_v12;
ALTER TABLE notification_inbox SET SCHEMA taskflow_v12;
