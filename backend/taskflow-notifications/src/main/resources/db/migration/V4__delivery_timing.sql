-- Only new SMTP acknowledgements have an observed time. Previous SENT rows stay undated.
ALTER TABLE notification_delivery
    ADD COLUMN smtp_accepted_at timestamptz,
    ADD COLUMN permission_deferred boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT notification_smtp_accepted_only_when_sent
        CHECK (smtp_accepted_at IS NULL OR state='SENT');

-- The expiry index covers only active work. Timing reports also need terminal deliveries.
CREATE INDEX notification_delivery_due_at ON notification_delivery(due_at);
