package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.Counters
import com.danidev.taskflow.task.application.Stats
import com.danidev.taskflow.task.application.port.output.DashboardReader
import com.danidev.taskflow.task.application.port.output.TaskRow
import com.danidev.taskflow.task.application.query.Filter
import com.danidev.taskflow.task.application.query.PagePosition
import com.danidev.taskflow.task.application.query.TaskPageQuery
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate
import org.springframework.stereotype.Component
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
        return requireNotNull(db.queryForObject(sql.counters(), sql.params) { r, _ ->
            Counters.fromTotals(
                total = r.getLong("total"),
                completed = r.getLong("completed"),
                overdue = r.getLong("overdue"),
                completedToday = r.getLong("completed_today"),
                upcoming = r.getLong("upcoming"),
                trash = r.getLong("trash"),
                high = r.getLong("high"),
                low = r.getLong("low"),
            )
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
