package com.danidev.taskflow.task.infrastructure.adapter.output.persistence.organization

import com.danidev.taskflow.task.application.organization.activity.ActivityEntry
import com.danidev.taskflow.task.application.organization.activity.ActivityReader
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
class JdbcActivity(private val db: JdbcTemplate) : ActivityReader {
    override fun entries(actor: UUID, project: UUID?, task: UUID?, offset: Long, limit: Int) = db.query(
        """SELECT a.id, a.project_id, a.task_id, a.actor_id, u.name AS actor_name,
                  a.event, a.title, coalesce(person.name, a.detail) AS detail, a.occurred_at
           FROM project_activity a
           LEFT JOIN users u ON u.id=a.actor_id
           LEFT JOIN users person ON person.id=a.member_id
           WHERE (?::uuid IS NULL OR a.project_id=?) AND (?::uuid IS NULL OR a.task_id=?)
             AND (a.owner_id=? OR EXISTS (
                 SELECT 1 FROM project_members m
                 WHERE m.user_id=? AND m.project_id=a.project_id
                   AND (a.task_id IS NULL OR EXISTS (
                       SELECT 1 FROM tasks t WHERE t.id=a.task_id AND t.project_id=m.project_id
                   ))
             ))
           ORDER BY a.id DESC LIMIT ? OFFSET ?""",
        { row, _ ->
            ActivityEntry(
                id = row.getLong("id"),
                projectId = row.getObject("project_id", UUID::class.java),
                taskId = row.getObject("task_id", UUID::class.java),
                actorId = row.getObject("actor_id", UUID::class.java),
                actorName = row.getString("actor_name") ?: "Cuenta no disponible",
                event = row.getString("event"),
                title = row.getString("title"),
                detail = row.getString("detail"),
                occurredAt = row.getTimestamp("occurred_at").toInstant(),
            )
        }, project, project, task, task, actor, actor, limit, offset,
    )
}
