package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.*
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.port.output.CurrentUser
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import java.sql.Date
import java.util.UUID

@Component
@Transactional
class JdbcPlanning(private val db: JdbcTemplate, private val actor: CurrentUser) : Planning {
    private fun lock(id: UUID): Plan {
        return db.query("""SELECT * FROM tasks WHERE id=? AND owner_id=?
            AND deleted_at IS NULL FOR UPDATE""", { r, _ ->
            Plan(Priority.valueOf(r.getString("priority")), r.getDate("due_date")?.toLocalDate(),
                r.getString("category"), (r.getArray("tags").array as Array<*>).map { it.toString() }.toSet())
        }, id, actor.id()).singleOrNull() ?: throw TaskNotFoundException(id)
    }

    override fun details(id: UUID): Details {
        val plan = lock(id)
        val items = db.query("SELECT * FROM subtasks WHERE task_id=? ORDER BY title,id", { r, _ ->
            Subtask(r.getObject("id", UUID::class.java), r.getString("title"), r.getBoolean("done"))
        }, id)
        return Details(plan, items)
    }

    override fun update(id: UUID, plan: Plan) {
        lock(id)
        db.update("""UPDATE tasks SET priority=?,due_date=?,category=?,tags=? WHERE id=? AND owner_id=?""",
            plan.priority.name, plan.dueDate?.let(Date::valueOf), plan.category?.trim(),
            org.springframework.jdbc.support.SqlArrayValue("text", *plan.tags.map { it.trim() }.distinct().toTypedArray()),
            id, actor.id())
    }

    override fun add(id: UUID, title: String): UUID {
        lock(id)
        val item = UUID.randomUUID()
        db.update("INSERT INTO subtasks(id,task_id,title) VALUES (?,?,?)", item, id, title.trim())
        return item
    }

    override fun change(id: UUID, item: UUID, done: Boolean?) {
        lock(id)
        val count = if (done == null) {
            db.update("DELETE FROM subtasks WHERE task_id=? AND id=?", id, item)
        } else {
            db.update("UPDATE subtasks SET done=? WHERE task_id=? AND id=?", done, id, item)
        }
        if (count == 0) throw TaskNotFoundException(item)
    }

    override fun restore(id: UUID) {
        if (db.update("UPDATE tasks SET deleted_at=NULL WHERE id=? AND owner_id=? AND deleted_at IS NOT NULL",
                id, actor.id()) == 0) throw TaskNotFoundException(id)
    }

    override fun search(filter: Filter, trash: Boolean): List<Map<String, Any?>> {
        val clauses = mutableListOf("owner_id=?", if (trash) "deleted_at IS NOT NULL" else "deleted_at IS NULL")
        val args = mutableListOf<Any>(actor.id())
        fun condition(sql: String, arg: Any) {
            clauses.add(sql)
            args.add(arg)
        }
        with(filter) {
            if (q.isNotBlank()) condition("strpos(lower(title || ' ' || coalesce(description,'')),lower(?))>0", q.trim())
            priority?.let { condition("priority=?", it.name) }
            category?.let { condition("category=?", it.trim()) }
            tag?.let { condition("?=ANY(tags)", it.trim()) }
            dueBefore?.let { condition("due_date<?", Date.valueOf(it)) }
            status?.let { condition("status=?", it.name) }
        }
        return db.queryForList("""SELECT id,title,description,status,priority,category,
            due_date::text AS "dueDate", array_to_string(tags, ',') AS tags FROM tasks
            WHERE ${clauses.joinToString(" AND ")} ORDER BY created_at DESC,id LIMIT ? OFFSET ?""",
            *args.toTypedArray(), filter.size, filter.page.toLong() * filter.size)
            .map { it + ("tags" to it["tags"].toString().split(',').filter(String::isNotEmpty)) }
    }

    override fun stats() = db.queryForMap("""SELECT count(*) AS total,
        count(*) FILTER (WHERE status='COMPLETED') AS completed,
        count(*) FILTER (WHERE status='PENDING') AS pending,
        count(*) FILTER (WHERE status='PENDING' AND due_date < CURRENT_DATE) AS overdue
        FROM tasks WHERE owner_id=? AND deleted_at IS NULL""", actor.id())
}
