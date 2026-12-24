package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.Reminder
import com.danidev.taskflow.task.application.exception.TaskChangedException
import com.danidev.taskflow.task.application.port.output.ReminderRepository
import com.danidev.taskflow.task.domain.exception.InvalidPlan
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import org.springframework.transaction.annotation.Transactional
import java.sql.Timestamp
import java.time.Instant
import java.util.UUID

@Repository
class JdbcReminders(private val db: JdbcTemplate) : ReminderRepository {
    override fun list(actor: UUID) = db.query(
        """SELECT r.id, r.task_id, t.title, r.remind_at, r.remind_at<=now() AS due, r.email_status
           FROM task_reminders r JOIN tasks t ON t.id=r.task_id
           WHERE r.user_id=? AND t.deleted_at IS NULL AND t.status='PENDING' AND $VISIBLE
           ORDER BY r.remind_at, r.id""",
        { row, _ -> Reminder(
            row.getObject("id", UUID::class.java), row.getObject("task_id", UUID::class.java),
            row.getString("title"), row.getTimestamp("remind_at").toInstant(), row.getBoolean("due"),
            row.getString("email_status"),
        ) }, actor, actor, actor,
    )

    @Transactional
    override fun schedule(actor: UUID, task: UUID, at: Instant, zone: String) {
        // Even a viewer may set a private alert. Nobody can set it for another account.
        if (db.lockVisibleTask(actor, task, write = false) != "PENDING") throw TaskChangedException()
        val saved = db.update(
            """INSERT INTO task_reminders (id, task_id, user_id, remind_at, time_zone)
               SELECT ?, ?, ?, ?, ? WHERE ? > clock_timestamp()
               ON CONFLICT (task_id,user_id) DO UPDATE SET id=excluded.id, remind_at=excluded.remind_at,
                   time_zone=excluded.time_zone""",
            UUID.randomUUID(), task, actor, Timestamp.from(at), zone, Timestamp.from(at),
        )
        if (saved != 1) throw InvalidPlan("Elige un momento futuro para el aviso.")
    }

    @Transactional
    override fun dismiss(actor: UUID, id: UUID): Boolean {
        db.recordActor(actor)
        return db.update("DELETE FROM task_reminders WHERE user_id=? AND id=?", actor, id) == 1
    }
}
