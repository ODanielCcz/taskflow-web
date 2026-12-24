package com.danidev.taskflow.notification.infrastructure.adapter.output.persistence

import com.danidev.taskflow.notification.application.port.output.NotificationSchedule
import com.danidev.taskflow.shared.application.QueueDepth
import com.danidev.taskflow.shared.application.port.output.ExpiredRecords
import com.danidev.taskflow.shared.application.port.output.QueueDepthSource
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.sql.Timestamp
import java.time.Instant
import java.util.UUID

@Repository
class JdbcNotificationSchedule(private val db: JdbcTemplate) : NotificationSchedule, ExpiredRecords, QueueDepthSource {
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    override fun once(eventId: UUID, apply: () -> Unit) {
        val inserted = db.update("INSERT INTO notification_inbox(event_id) VALUES (?) ON CONFLICT DO NOTHING", eventId)
        if (inserted == 1) apply()
    }

    override fun schedule(taskId: UUID, reminderId: UUID, dueAt: Instant) {
        db.update(
            """INSERT INTO notification_delivery(task_id,reminder_id,due_at,next_attempt_at) VALUES (?,?,?,?)
               ON CONFLICT (reminder_id) DO UPDATE SET due_at=excluded.due_at,
                 next_attempt_at=excluded.next_attempt_at, updated_at=clock_timestamp()
               WHERE notification_delivery.state='PENDING' AND notification_delivery.task_id=excluded.task_id""",
            taskId, reminderId, Timestamp.from(dueAt), Timestamp.from(dueAt),
        )
    }

    override fun cancel(reminderId: UUID) {
        db.update("$CANCEL AND reminder_id=?", reminderId)
    }

    override fun complete(taskId: UUID) {
        db.update("$CANCEL AND task_id=?", taskId)
    }

    override fun depths() = db.query(
        """SELECT count(*) FILTER (WHERE state IN ('PENDING','RETRY') AND next_attempt_at<=now()) AS ready,
                  count(*) FILTER (WHERE state='FAILED') AS failed, count(*) FILTER (WHERE state='UNKNOWN') AS unknown
           FROM notification_delivery WHERE state IN ('PENDING','RETRY','FAILED','UNKNOWN')""",
        { row, _ ->
            listOf(
                QueueDepth("email", "ready", row.getLong("ready")),
                QueueDepth("email", "failed", row.getLong("failed")),
                QueueDepth("email", "unknown", row.getLong("unknown")),
            )
        },
    ).single()

    override fun purgeExpired() {
        db.update("DELETE FROM notification_inbox WHERE received_at < now()-interval '30 days'")
        db.update(
            """DELETE FROM notification_delivery WHERE state IN ('SENT','FAILED','SKIPPED','CANCELLED')
               AND updated_at < now()-interval '30 days'""",
        )
    }

    private companion object {
        const val CANCEL = """UPDATE notification_delivery SET state='CANCELLED', updated_at=clock_timestamp(),
            token=NULL, lease_until=NULL WHERE state IN ('PENDING','RETRY','RESERVED')"""
    }
}
