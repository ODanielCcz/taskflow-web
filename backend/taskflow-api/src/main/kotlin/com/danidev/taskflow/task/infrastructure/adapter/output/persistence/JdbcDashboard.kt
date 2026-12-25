package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.Counters
import com.danidev.taskflow.task.application.Stats
import com.danidev.taskflow.task.application.TaskSummary
import com.danidev.taskflow.task.application.port.output.DashboardReader
import com.danidev.taskflow.task.application.port.output.TaskRow
import com.danidev.taskflow.task.application.query.Filter
import com.danidev.taskflow.task.application.query.PagePosition
import com.danidev.taskflow.task.application.query.TaskPageQuery
import com.danidev.taskflow.task.domain.Priority
import com.danidev.taskflow.task.domain.TaskStatus
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate
import org.springframework.stereotype.Component
import java.sql.ResultSet
import java.time.LocalDate
import java.util.UUID

@Component
class JdbcDashboard(private val db: NamedParameterJdbcTemplate) : DashboardReader {
    override fun search(query: TaskPageQuery, limit: Int, position: PagePosition?): List<TaskRow> {
        val sql = DashboardSql(query.actor, query.filter, query.trash)
        return db.query(sql.page(limit, position), sql.params) { row, _ ->
            TaskRow(row.summary(), row.getTimestamp("created_at").toInstant())
        }
    }

    private fun ResultSet.summary(): TaskSummary {
        val plan = readPlan()
        return TaskSummary(
            id = getObject("id", UUID::class.java),
            title = getString("title"),
            description = getString("description"),
            status = TaskStatus.valueOf(getString("status")),
            priority = plan.priority,
            category = plan.category,
            dueDate = plan.dueDate,
            tags = plan.tags,
            projectId = plan.projectId,
            recurrence = plan.recurrence,
            version = getLong("version"),
            editable = getBoolean("editable"),
        )
    }

    override fun month(owner: UUID, start: LocalDate, filter: Filter): Map<String, Long> {
        val sql = DashboardSql(owner, filter, false)
        sql.params.addValue("start", start).addValue("end", start.plusMonths(1))
        return db.query(
            """SELECT due_date, count(*) FROM (${sql.visible("due_date")}) visible
               WHERE due_date>=:start AND due_date<:end GROUP BY due_date""", sql.params,
        ) { r, _ -> r.getDate(1).toString() to r.getLong(2) }.toMap()
    }

    override fun counters(owner: UUID, day: LocalDate, filter: Filter): Counters {
        val sql = DashboardSql(owner, filter, null)
        sql.params.addValue("today", day)
        return requireNotNull(db.queryForObject("""
            SELECT count(*) FILTER (WHERE deleted_at IS NULL) AS total,
                count(*) FILTER (WHERE deleted_at IS NULL AND status='COMPLETED') AS completed,
                count(*) FILTER (WHERE deleted_at IS NULL AND status='PENDING' AND due_date < :today) AS overdue,
                count(*) FILTER (WHERE deleted_at IS NULL AND (due_date = :today OR
                    (status='PENDING' AND (due_date IS NULL OR due_date < :today)))) AS today,
                count(*) FILTER (WHERE deleted_at IS NULL AND status='PENDING' AND due_date > :today) AS upcoming,
                count(*) FILTER (WHERE deleted_at IS NOT NULL) AS trash,
                count(*) FILTER (WHERE deleted_at IS NULL AND priority='HIGH') AS high,
                count(*) FILTER (WHERE deleted_at IS NULL AND priority='NORMAL') AS normal,
                count(*) FILTER (WHERE deleted_at IS NULL AND priority='LOW') AS low
            FROM (${sql.visible("deleted_at, status, due_date, priority")}) visible
        """, sql.params) { r, _ ->
            val total = r.getLong("total")
            val completed = r.getLong("completed")
            Counters(total, completed, total - completed, r.getLong("overdue"), r.getLong("today"),
                r.getLong("upcoming"), r.getLong("trash"), Priority.entries.associateWith { r.getLong(it.name) })
        })
    }

    override fun stats(owner: UUID, filter: Filter): Stats {
        val sql = DashboardSql(owner, filter, false)
        // The legacy stats endpoint has no device date. Use the account zone when configured.
        return requireNotNull(db.queryForObject(
            """SELECT count(*) AS total,
                count(*) FILTER (WHERE status='COMPLETED') AS completed,
                count(*) FILTER (WHERE status='PENDING') AS pending,
                count(*) FILTER (WHERE status='PENDING' AND due_date < COALESCE(
                    (SELECT (now() AT TIME ZONE time_zone)::date FROM user_preferences WHERE user_id=:actor),
                    CURRENT_DATE
                )) AS overdue
               FROM (${sql.visible("status, due_date")}) visible""", sql.params,
        ) { row, _ -> Stats(row.getLong("total"), row.getLong("completed"), row.getLong("pending"), row.getLong("overdue")) })
    }
}
