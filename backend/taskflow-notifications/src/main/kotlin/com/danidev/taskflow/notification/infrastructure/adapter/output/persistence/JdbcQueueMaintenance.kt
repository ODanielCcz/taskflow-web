package com.danidev.taskflow.notification.infrastructure.adapter.output.persistence

import com.danidev.taskflow.notification.application.QueueDepth
import com.danidev.taskflow.notification.application.port.output.QueueMaintenance
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository

@Repository
class JdbcQueueMaintenance(private val db: JdbcTemplate) : QueueMaintenance {
    override fun depths() = db.query(
        """SELECT count(*) FILTER (WHERE state IN ('PENDING','RETRY') AND next_attempt_at<=now()) AS ready,
                  count(*) FILTER (WHERE state='FAILED') AS failed, count(*) FILTER (WHERE state='UNKNOWN') AS unknown,
                  (SELECT count(*) FROM notification_receipt_outbox WHERE failed_at IS NULL AND available_at<=now()) AS receipts,
                  (SELECT count(*) FROM notification_receipt_outbox WHERE failed_at IS NOT NULL) AS rejected
           FROM notification_delivery WHERE state IN ('PENDING','RETRY','FAILED','UNKNOWN')""",
        { row, _ ->
            listOf(
                QueueDepth("email", "ready", row.getLong("ready")),
                QueueDepth("email", "failed", row.getLong("failed")),
                QueueDepth("email", "unknown", row.getLong("unknown")),
                QueueDepth("receipts", "ready", row.getLong("receipts")),
                QueueDepth("receipts", "failed", row.getLong("rejected")),
            )
        },
    ).single()

    override fun reminders(allowanceSeconds: Long) = db.readReminderWindow(allowanceSeconds)

    override fun purgeExpired() {
        db.update("DELETE FROM notification_inbox WHERE received_at < now()-interval '30 days'")
        db.update(
            """DELETE FROM notification_delivery d WHERE state IN ('SENT','FAILED','SKIPPED','CANCELLED')
               AND updated_at < now()-interval '30 days'
               AND NOT EXISTS (SELECT 1 FROM notification_receipt_outbox r WHERE r.reminder_id=d.reminder_id)""",
        )
    }
}
