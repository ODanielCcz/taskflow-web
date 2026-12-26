package com.danidev.taskflow.task.infrastructure.adapter.output.persistence.organization

import com.danidev.taskflow.task.application.organization.activity.ActivityEntry
import com.danidev.taskflow.task.application.organization.activity.ActivityReader
import com.danidev.taskflow.task.application.organization.activity.ActivityWindow
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
class JdbcActivity(private val db: NamedParameterJdbcTemplate) : ActivityReader {
    override fun entries(actor: UUID, project: UUID?, task: UUID?, window: ActivityWindow): List<ActivityEntry> {
        val filters = buildString {
            if (project != null) append(" AND a.project_id=:project")
            if (task != null) append(" AND a.task_id=:task")
            if (window.beforeId != null) append(" AND a.id<:beforeId")
        }
        val membership = when {
            project != null -> " AND m.project_id=:project"
            task != null -> " AND m.project_id=(SELECT project_id FROM tasks WHERE id=:task)"
            else -> ""
        }
        // Bound each indexed stream before merging. A moved task no longer grants its former team access.
        return db.query(
            """WITH visible AS (
                   (SELECT a.* FROM project_activity a
                    WHERE a.owner_id=:actor $filters
                    ORDER BY a.id DESC LIMIT :take)
                   UNION ALL
                   SELECT shared.* FROM project_members m
                   CROSS JOIN LATERAL (
                       SELECT a.* FROM project_activity a
                       LEFT JOIN tasks t ON t.id=a.task_id AND t.project_id=a.project_id
                       WHERE a.project_id=m.project_id AND a.owner_id<>:actor $filters
                         AND (a.task_id IS NULL OR t.id IS NOT NULL)
                       ORDER BY a.id DESC LIMIT :take
                   ) shared
                   WHERE m.user_id=:actor $membership
               ), page AS (
                   SELECT * FROM visible ORDER BY id DESC LIMIT :limit OFFSET :offset
               )
               SELECT a.id, a.project_id, a.task_id, a.actor_id, u.name AS actor_name,
                      a.event, a.title, coalesce(person.name, a.detail) AS detail, a.occurred_at
               FROM page a
               LEFT JOIN users u ON u.id=a.actor_id
               LEFT JOIN users person ON person.id=a.member_id
               ORDER BY a.id DESC""",
            mapOf(
                "actor" to actor, "task" to task, "project" to project, "beforeId" to window.beforeId,
                "take" to window.offset + window.limit, "limit" to window.limit, "offset" to window.offset,
            ),
        ) { row, _ ->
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
        }
    }
}
