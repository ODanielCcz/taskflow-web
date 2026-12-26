package com.danidev.taskflow.task.infrastructure.adapter.output.persistence.organization

import com.danidev.taskflow.task.application.organization.tags.TagRepository
import com.danidev.taskflow.task.application.organization.tags.TagView
import com.danidev.taskflow.task.domain.TagFields
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
class JdbcTagCatalog(private val db: JdbcTemplate) : TagRepository {
    override fun list(actor: UUID) = db.query(
        """WITH shared AS (
               SELECT DISTINCT t.owner_id, unnest(t.tags) AS name
               FROM project_members m JOIN tasks t ON t.project_id=m.project_id
               WHERE m.user_id=? AND t.owner_id<>? AND t.deleted_at IS NULL AND cardinality(t.tags)>0
           )
           SELECT id, owner_id, name, color FROM (
               SELECT id, owner_id, name, color FROM task_tags WHERE owner_id=?
               UNION ALL
               SELECT tag.id, tag.owner_id, tag.name, tag.color FROM shared
               JOIN task_tags tag USING (owner_id, name)
           ) visible
           ORDER BY lower(name), id""",
        { row, _ ->
            TagView(
                row.getObject("id", UUID::class.java),
                row.getObject("owner_id", UUID::class.java),
                row.getString("name"),
                row.getString("color"),
            )
        }, actor, actor, actor,
    )

    override fun create(owner: UUID, fields: TagFields): UUID {
        val id = UUID.randomUUID()
        db.update(
            "INSERT INTO task_tags(id,owner_id,name,color) VALUES (?,?,?,?)",
            id, owner, fields.name, fields.color,
        )
        return id
    }

    override fun update(owner: UUID, tag: UUID, fields: TagFields): Boolean {
        val oldName = db.query(
            "SELECT name FROM task_tags WHERE id=? AND owner_id=? FOR UPDATE",
            { row, _ -> row.getString("name") }, tag, owner,
        ).singleOrNull() ?: return false
        db.update("UPDATE task_tags SET name=?, color=? WHERE id=? AND owner_id=?", fields.name, fields.color, tag, owner)
        if (oldName != fields.name) {
            db.update(
                "UPDATE tasks SET tags=array_replace(tags, ?, ?) WHERE owner_id=? AND ?=ANY(tags)",
                oldName, fields.name, owner, oldName,
            )
        }
        return true
    }
}
