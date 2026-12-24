package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.Counters
import com.danidev.taskflow.task.application.Stats
import com.danidev.taskflow.task.application.TaskSummary
import com.danidev.taskflow.task.application.port.output.DashboardReader
import com.danidev.taskflow.task.application.query.Filter
import com.danidev.taskflow.task.domain.Priority
import com.danidev.taskflow.task.domain.TaskStatus
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Component
import java.sql.Date
import java.time.LocalDate
import java.util.UUID

@Component
class JdbcDashboard(private val db: JdbcTemplate) : DashboardReader {
    private fun criteria(owner: UUID, filter: Filter, trash: Boolean?): Pair<String, List<Any>> {
        val clauses = mutableListOf(VISIBLE)
        if (trash != null) clauses.add(if (trash) "deleted_at IS NOT NULL" else "deleted_at IS NULL")
        val args = mutableListOf<Any>(owner, owner)
        fun condition(sql: String, arg: Any) {
            clauses.add(sql)
            args.add(arg)
        }
        with(filter) {
            projectId?.let { condition("project_id=?", it) }
            if (unassigned) clauses.add("project_id IS NULL")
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

    override fun search(owner: UUID, filter: Filter, trash: Boolean, limit: Int): List<TaskSummary> {
        val (where, args) = criteria(owner, filter, trash)
        val order = if (filter.after != null) "due_date,created_at DESC,id" else "created_at DESC,id"
        return db.query(
            """SELECT id, title, description, status, priority, category, due_date, tags,
                      project_id, recurrence, version, $EDITABLE AS editable
               FROM tasks WHERE $where ORDER BY $order LIMIT ? OFFSET ?""",
            { row, _ ->
                val plan = row.readPlan()
                TaskSummary(
                    id = row.getObject("id", UUID::class.java),
                    title = row.getString("title"),
                    description = row.getString("description"),
                    status = TaskStatus.valueOf(row.getString("status")),
                    priority = plan.priority,
                    category = plan.category,
                    dueDate = plan.dueDate,
                    tags = plan.tags,
                    projectId = plan.projectId,
                    recurrence = plan.recurrence,
                    version = row.getLong("version"),
                    editable = row.getBoolean("editable"),
                )
            },
            owner, owner, *args.toTypedArray(), limit, filter.page.toLong() * filter.size,
        )
    }

    override fun month(owner: UUID, start: LocalDate, filter: Filter): Map<String, Long> {
        val (where, args) = criteria(owner, filter, false)
        return db.query("""SELECT due_date, count(*) FROM tasks WHERE $where
            AND due_date >= ? AND due_date < ? GROUP BY due_date""",
            { r, _ -> r.getDate(1).toString() to r.getLong(2) },
            *args.toTypedArray(), Date.valueOf(start), Date.valueOf(start.plusMonths(1))).toMap()
    }

    override fun counters(owner: UUID, day: LocalDate, filter: Filter): Counters {
        val (where, args) = criteria(owner, filter, null)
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
            FROM tasks WHERE $where
        """, { r, _ ->
            val total = r.getLong("total")
            val completed = r.getLong("completed")
            Counters(total, completed, total - completed, r.getLong("overdue"), r.getLong("today"),
                r.getLong("upcoming"), r.getLong("trash"), Priority.entries.associateWith { r.getLong(it.name) })
        }, date, date, date, date, *args.toTypedArray())
    }

    override fun stats(owner: UUID, filter: Filter): Stats {
        val (where, args) = criteria(owner, filter, false)
        // The legacy stats endpoint has no device date. Use the account zone when configured.
        return requireNotNull(db.queryForObject(
            """SELECT count(*) AS total,
                count(*) FILTER (WHERE status='COMPLETED') AS completed,
                count(*) FILTER (WHERE status='PENDING') AS pending,
                count(*) FILTER (WHERE status='PENDING' AND due_date < COALESCE(
                    (SELECT (now() AT TIME ZONE time_zone)::date FROM user_preferences WHERE user_id=?),
                    CURRENT_DATE
                )) AS overdue
               FROM tasks WHERE $where""",
            { row, _ -> Stats(row.getLong("total"), row.getLong("completed"), row.getLong("pending"), row.getLong("overdue")) },
            owner, *args.toTypedArray(),
        ))
    }
}
