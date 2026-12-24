-- transfer.mjs stages only identifiers, timestamps and delivery state on a cold upgrade.
-- Flyway imports the snapshot before listeners or timers can see it.
SET LOCAL TIME ZONE 'UTC';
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
    IF expected IS NULL AND to_regclass('taskflow_transfer.delivery') IS NULL
        AND to_regclass('taskflow_transfer.inbox') IS NULL THEN
        RETURN;
    END IF;
    IF expected IS NULL OR to_regclass('taskflow_transfer.snapshot') IS NULL
        OR to_regclass('taskflow_transfer.delivery') IS NULL OR to_regclass('taskflow_transfer.inbox') IS NULL THEN
        RAISE EXCEPTION 'Missing V12 staging tables';
    END IF;
    LOCK TABLE taskflow_transfer.inbox,taskflow_transfer.delivery IN ACCESS EXCLUSIVE MODE;
    IF expected IS DISTINCT FROM (SELECT fingerprint FROM taskflow_transfer.snapshot) THEN
        RAISE EXCEPTION 'Incomplete notification snapshot';
    END IF;
    INSERT INTO notification_inbox(event_id,received_at)
        SELECT event_id,received_at FROM taskflow_transfer.inbox;

    INSERT INTO notification_delivery(
        reminder_id,delivery_id,task_id,due_at,next_attempt_at,state,attempts,token,lease_until,updated_at,authorization_started
    )
        SELECT reminder_id,reminder_id,task_id,due_at,next_attempt_at,state,attempts,token,lease_until,updated_at,attempts>0
        FROM taskflow_transfer.delivery;

    -- No old worker is allowed to resume. A reservation is safe, an SMTP result is not.
    UPDATE notification_delivery
        SET state=CASE WHEN state='SENDING' THEN 'UNKNOWN' WHEN attempts>0 THEN 'RETRY' ELSE 'PENDING' END,
            token=NULL,lease_until=NULL,updated_at=clock_timestamp()
        WHERE state IN ('SENDING','RESERVED');

    DROP VIEW taskflow_transfer.snapshot;
    DROP TABLE taskflow_transfer.inbox, taskflow_transfer.delivery;
END $$;
