package com.danidev.taskflow.notification.infrastructure.adapter.output.persistence

import com.danidev.taskflow.transport.telemetry.Telemetry
import com.danidev.taskflow.notification.application.port.output.NotificationSchedule
import com.danidev.taskflow.notification.domain.*
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import org.springframework.transaction.annotation.Transactional
import java.sql.Timestamp
import java.time.Instant
import java.util.UUID

@Repository
class JdbcNotificationSchedule(private val db: JdbcTemplate) : NotificationSchedule {
    @Transactional
    override fun once(message: TaskMessage, apply: () -> Unit) {
        val event = message.event
        // The task may have no local row yet. Serialize even a cancellation that beats its schedule.
        db.query("SELECT pg_advisory_xact_lock(hashtextextended(?::text,0))", { _, _ -> Unit }, event.taskId)
        val inserted = db.update(
            """INSERT INTO notification_inbox(event_id,cancelled_reminder,completed_task)
               VALUES (?,?,?) ON CONFLICT DO NOTHING""",
            message.id, (event as? ReminderCancelled)?.reminderId, (event as? TaskCompleted)?.taskId,
        )
        if (inserted == 1) apply()
    }

    override fun schedule(taskId: UUID, reminderId: UUID, dueAt: Instant, sequence: Long) {
        db.update(
            """INSERT INTO notification_delivery(task_id,reminder_id,due_at,next_attempt_at,event_sequence,trace_parent)
               SELECT ?,?,?,?,?,? WHERE NOT EXISTS (
                 SELECT 1 FROM notification_inbox WHERE cancelled_reminder=? OR completed_task=?
               )
               ON CONFLICT (reminder_id) DO UPDATE SET due_at=excluded.due_at, event_sequence=excluded.event_sequence,
                 next_attempt_at=excluded.next_attempt_at, permission_deferred=false,
                 trace_parent=excluded.trace_parent, updated_at=clock_timestamp()
               WHERE notification_delivery.state='PENDING' AND notification_delivery.task_id=excluded.task_id
                 AND notification_delivery.event_sequence<excluded.event_sequence""",
            taskId, reminderId, Timestamp.from(dueAt), Timestamp.from(dueAt), sequence, Telemetry.currentParent(), reminderId, taskId,
        )
    }

    override fun cancel(reminderId: UUID) {
        db.update("$CANCEL AND reminder_id=?", reminderId)
    }

    override fun complete(taskId: UUID) {
        db.update("$CANCEL AND task_id=?", taskId)
    }

    private companion object {
        const val CANCEL = """UPDATE notification_delivery SET state='CANCELLED', updated_at=clock_timestamp(),
            token=NULL, lease_until=NULL WHERE state IN ('PENDING','RETRY','RESERVED')"""
    }
}
