package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.api.ReminderLookup
import com.danidev.taskflow.task.api.ReminderTarget
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
class JdbcReminderLookup(private val db: JdbcTemplate) : ReminderLookup {
    override fun current(reminderId: UUID): ReminderTarget? = db.query(
        """SELECT r.user_id, t.title, r.remind_at<=clock.checked_at AS due
           FROM task_reminders r
           JOIN tasks t ON t.id=r.task_id
           CROSS JOIN (SELECT clock_timestamp() AS checked_at) clock
           WHERE r.id=? AND t.status='PENDING' AND t.deleted_at IS NULL
             AND r.remind_at >= clock.checked_at - interval '15 minutes'
             AND (t.owner_id=r.user_id OR EXISTS (
                 SELECT 1 FROM project_members m WHERE m.project_id=t.project_id AND m.user_id=r.user_id
             ))""",
        { row, _ -> ReminderTarget(row.getObject("user_id", UUID::class.java), row.getString("title"), row.getBoolean("due")) },
        reminderId,
    ).singleOrNull()
}
