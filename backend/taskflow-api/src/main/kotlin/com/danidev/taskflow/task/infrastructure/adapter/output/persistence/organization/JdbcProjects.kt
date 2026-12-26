package com.danidev.taskflow.task.infrastructure.adapter.output.persistence.organization

import com.danidev.taskflow.task.application.organization.projects.ProjectRepository
import com.danidev.taskflow.task.application.organization.projects.ProjectSummary
import com.danidev.taskflow.task.domain.ProjectFields
import com.danidev.taskflow.task.domain.ProjectRole
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
class JdbcProjects(private val db: JdbcTemplate) : ProjectRepository {
    override fun list(actor: UUID) = db.query(
        """SELECT p.id, p.owner_id, u.name AS owner_name, p.name, p.color, p.icon, p.archived,
                  CASE WHEN p.owner_id=? THEN 'OWNER' ELSE m.role END AS role, counts.total, counts.completed
           FROM projects p
           JOIN users u ON u.id=p.owner_id
           LEFT JOIN project_members m ON m.project_id=p.id AND m.user_id=?
           CROSS JOIN LATERAL (
               SELECT count(*) AS total, count(*) FILTER (WHERE t.status='COMPLETED') AS completed
               FROM tasks t WHERE t.project_id=p.id AND t.deleted_at IS NULL
           ) counts
           WHERE p.owner_id=? OR m.user_id IS NOT NULL
           ORDER BY p.archived, lower(p.name), p.id""",
        { row, _ ->
            ProjectSummary(
                id = row.getObject("id", UUID::class.java),
                ownerId = row.getObject("owner_id", UUID::class.java),
                ownerName = row.getString("owner_name"),
                name = row.getString("name"),
                color = row.getString("color"),
                icon = row.getString("icon"),
                archived = row.getBoolean("archived"),
                role = ProjectRole.valueOf(row.getString("role")),
                total = row.getLong("total"),
                completed = row.getLong("completed"),
            )
        }, actor, actor, actor,
    )

    override fun create(owner: UUID, fields: ProjectFields): UUID {
        val id = UUID.randomUUID()
        db.update(
            "INSERT INTO projects(id, owner_id, name, color, icon) VALUES (?,?,?,?,?)",
            id, owner, fields.name, fields.color, fields.icon,
        )
        return id
    }

    override fun update(owner: UUID, project: UUID, fields: ProjectFields, archived: Boolean) = db.update(
        "UPDATE projects SET name=?, color=?, icon=?, archived=? WHERE id=? AND owner_id=?",
        fields.name, fields.color, fields.icon, archived, project, owner,
    ) == 1
}
