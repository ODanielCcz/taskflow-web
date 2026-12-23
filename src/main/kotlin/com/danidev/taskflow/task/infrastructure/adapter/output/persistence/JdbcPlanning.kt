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
class JdbcPlanning(private val db: JdbcTemplate, private val actor: CurrentUser) : Planning, DashboardReader {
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

    override fun search(filter: Filter, trash: Boolean) =
        findTasks(actor.id(), filter, trash, filter.size)

    override fun page(owner: UUID, filter: Filter, trash: Boolean) =
        findTasks(owner, filter, trash, filter.size + 1)

    private fun criteria(owner: UUID, filter: Filter, trash: Boolean): Pair<String, List<Any>> {
        val clauses = mutableListOf("owner_id=?", if (trash) "deleted_at IS NOT NULL" else "deleted_at IS NULL")
        val args = mutableListOf<Any>(owner)
        fun condition(sql: String, arg: Any) {
            clauses.add(sql)
            args.add(arg)
        }
        with(filter) {
            if (q.isNotBlank()) condition("strpos(lower(concat_ws(' ', title, description, category, array_to_string(tags,' '))),lower(?))>0", q.trim())
            priority?.let { condition("priority=?", it.name) }
            category?.let { condition("category=?", it.trim()) }
            tag?.let { condition("?=ANY(tags)", it.trim()) }
            dueBefore?.let { condition("due_date<?", Date.valueOf(it)) }
            status?.let { condition("status=?", it.name) }

            on?.let { condition("due_date=?", Date.valueOf(it)) }
            after?.let { condition("due_date>?", Date.valueOf(it)) }
            agenda?.let {
                condition("(due_date=? OR (status='PENDING' AND (due_date IS NULL OR due_date<?)))", Date.valueOf(it))
                args.add(Date.valueOf(it))
            }
        }
        return clauses.joinToString(" AND ") to args
    }

    private fun findTasks(owner: UUID, filter: Filter, trash: Boolean, limit: Int): List<Map<String, Any?>> {
        val (where, args) = criteria(owner, filter, trash)
        val order = if (filter.after != null) "due_date,created_at DESC,id" else "created_at DESC,id"
        return db.queryForList("""SELECT id,title,description,status,priority,category,
            due_date::text AS "dueDate", array_to_string(tags, ',') AS tags FROM tasks
            WHERE $where ORDER BY $order LIMIT ? OFFSET ?""",
            *args.toTypedArray(), limit, filter.page.toLong() * filter.size)
            .map { it + ("tags" to it["tags"].toString().split(',').filter(String::isNotEmpty)) }
    }

    override fun month(owner: UUID, start: java.time.LocalDate, filter: Filter): Map<String, Long> {
        val (where, args) = criteria(owner, filter, false)
        return db.query("""SELECT due_date, count(*) FROM tasks WHERE $where
            AND due_date >= ? AND due_date < ? GROUP BY due_date""",
            { r, _ -> r.getDate(1).toString() to r.getLong(2) },
            *args.toTypedArray(), Date.valueOf(start), Date.valueOf(start.plusMonths(1))).toMap()
    }

    override fun counters(owner: UUID, day: java.time.LocalDate): Counters {
        val date = Date.valueOf(day)
        return db.queryForObject("""
            SELECT count(*) FILTER (WHERE deleted_at IS NULL) AS total,
                count(*) FILTER (WHERE deleted_at IS NULL AND status='COMPLETED') AS completed,
                count(*) FILTER (WHERE deleted_at IS NULL AND status='PENDING' AND due_date < ?) AS overdue,
                count(*) FILTER (WHERE deleted_at IS NULL AND (due_date = ? OR
                    (status='PENDING' AND (due_date IS NULL OR due_date < ?)))) AS today,
                count(*) FILTER (WHERE deleted_at IS NULL AND status='PENDING' AND due_date > ?) AS upcoming,
                count(*) FILTER (WHERE deleted_at IS NOT NULL) AS trash,
                count(*) FILTER (WHERE deleted_at IS NULL AND priority='HIGH') AS high,
                count(*) FILTER (WHERE deleted_at IS NULL AND priority='NORMAL') AS normal,
                count(*) FILTER (WHERE deleted_at IS NULL AND priority='LOW') AS low
            FROM tasks WHERE owner_id=?
        """, { r, _ ->
            val total = r.getLong("total")
            val completed = r.getLong("completed")
            Counters(total, completed, total - completed, r.getLong("overdue"), r.getLong("today"),
                r.getLong("upcoming"), r.getLong("trash"), Priority.entries.associateWith { r.getLong(it.name) })
        }, date, date, date, date, owner)
    }

    override fun stats() = db.queryForMap("""SELECT count(*) AS total,
        count(*) FILTER (WHERE status='COMPLETED') AS completed,
        count(*) FILTER (WHERE status='PENDING') AS pending,
        count(*) FILTER (WHERE status='PENDING' AND due_date < CURRENT_DATE) AS overdue
        FROM tasks WHERE owner_id=? AND deleted_at IS NULL""", actor.id())
}
