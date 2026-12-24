package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.port.output.ReminderMail
import com.danidev.taskflow.task.application.port.output.ReminderQueue
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.util.UUID

@Component
class ReminderOutbox(private val db: JdbcTemplate, private val mail: ReminderMail) : ReminderQueue {
    private companion object {
        const val SOURCE = """
            FROM task_reminders r
            JOIN tasks t ON t.id=r.task_id
            JOIN users u ON u.id=r.user_id
            JOIN user_preferences p ON p.user_id=u.id
            WHERE p.email_notifications AND u.verified AND u.status='ACTIVE'
              AND t.deleted_at IS NULL AND t.status='PENDING'
              AND (t.owner_id=r.user_id OR EXISTS (
                  SELECT 1 FROM project_members m WHERE m.user_id=r.user_id AND m.project_id=t.project_id
              ))
              AND r.remind_at BETWEEN now()-interval '15 minutes' AND now()"""
    }

    // Commit the claim before talking to SMTP. A crash after delivery must never resend the same alert.
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    override fun claim(): UUID? = db.query(
        """UPDATE task_reminders SET email_status='CLAIMED' WHERE id=(
            SELECT r.id $SOURCE AND r.email_status IS NULL
            ORDER BY r.remind_at, r.id LIMIT 1 FOR UPDATE OF r SKIP LOCKED
        ) RETURNING id""",
        { row, _ -> row.getObject("id", UUID::class.java) },
    ).singleOrNull()

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    override fun deliver(id: UUID) {
        // Recheck preferences, membership and identity after any reschedule or cancellation.
        val target = db.query(
            "SELECT u.email, t.title $SOURCE AND r.email_status='CLAIMED' AND r.id=? FOR UPDATE OF r",
            { row, _ -> row.getString("email") to row.getString("title") }, id,
        ).singleOrNull() ?: return
        val status = if (mail.deliver(target.first, target.second)) "SENT" else "FAILED"
        db.update("UPDATE task_reminders SET email_status=? WHERE id=?", status, id)
    }
}
