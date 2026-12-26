package com.danidev.taskflow.task.application

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.exception.InvalidTaskCursor
import com.danidev.taskflow.task.application.port.output.DashboardReader
import com.danidev.taskflow.task.application.port.output.TaskCursors
import com.danidev.taskflow.task.application.query.Filter
import com.danidev.taskflow.task.application.query.PagePosition
import com.danidev.taskflow.task.application.query.TaskPageQuery
import com.danidev.taskflow.task.domain.Priority
import com.danidev.taskflow.task.domain.Recurrence
import com.danidev.taskflow.task.domain.TaskStatus
import java.time.LocalDate
import java.util.UUID

data class Counters(
    val total: Long,
    val completed: Long,
    val pending: Long,
    val overdue: Long,
    val today: Long,
    val upcoming: Long,
    val trash: Long,
    val priorities: Map<Priority, Long>,
) {
    companion object {
        fun fromTotals(
            total: Long,
            completed: Long,
            overdue: Long,
            completedToday: Long,
            upcoming: Long,
            trash: Long,
            high: Long,
            low: Long,
        ): Counters {
            val pending = total - completed
            // Today's agenda includes overdue and unscheduled pending work, plus completed tasks due today.
            val today = pending - upcoming + completedToday
            val priorities = Priority.entries.associateWith {
                when (it) {
                    Priority.HIGH -> high
                    Priority.NORMAL -> total - high - low
                    Priority.LOW -> low
                }
            }
            return Counters(total, completed, pending, overdue, today, upcoming, trash, priorities)
        }
    }
}

data class Stats(val total: Long, val completed: Long, val pending: Long, val overdue: Long)

data class TaskSummary(
    val id: UUID,
    val title: String,
    val description: String?,
    val status: TaskStatus,
    val priority: Priority,
    val category: String?,
    val dueDate: LocalDate?,
    val tags: Set<String>,
    val projectId: UUID?,
    val recurrence: Recurrence?,
    val version: Long,
    val capabilities: TaskCapabilities,
) {
    val editable get() = capabilities.edit
}

data class TaskPage(val items: List<TaskSummary>, val hasMore: Boolean, val nextCursor: String?)

class Dashboard(
    private val actor: CurrentUser,
    private val reader: DashboardReader,
    private val cursors: TaskCursors,
) {
    fun counters(day: LocalDate, filter: Filter) = reader.counters(actor.id(), day, filter.validated())
    fun stats(filter: Filter) = reader.stats(actor.id(), filter.validated())

    fun month(day: LocalDate, filter: Filter) =
        reader.month(actor.id(), day.withDayOfMonth(1), filter.validated())

    fun search(filter: Filter, trash: Boolean) =
        reader.search(TaskPageQuery(actor.id(), filter.validated(), trash), filter.size).map { it.item }

    fun page(filter: Filter, trash: Boolean, cursor: String?): TaskPage {
        val query = TaskPageQuery(actor.id(), filter.validated(), trash)
        if (cursor != null && filter.page != 0) throw InvalidTaskCursor()
        val position = cursor?.let { cursors.decode(query, it) }
        val rows = reader.search(query, filter.size + 1, position)
        // The extra row signals that another page exists. Resume after the last returned row.
        val next = if (rows.size > filter.size) {
            val (item, createdAt) = rows[filter.size - 1]
            cursors.encode(query, PagePosition(createdAt, item.id, item.dueDate.takeIf { filter.after != null }))
        } else null
        return TaskPage(rows.take(filter.size).map { it.item }, next != null, next)
    }
}
