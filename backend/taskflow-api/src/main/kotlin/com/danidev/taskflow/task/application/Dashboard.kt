package com.danidev.taskflow.task.application

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.port.output.DashboardReader
import com.danidev.taskflow.task.application.query.Filter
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
)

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
    val editable: Boolean,
)

data class TaskPage(val items: List<TaskSummary>, val hasMore: Boolean)

class Dashboard(private val actor: CurrentUser, private val reader: DashboardReader) {
    fun counters(day: LocalDate, filter: Filter) = reader.counters(actor.id(), day, filter.validated())
    fun stats(filter: Filter) = reader.stats(actor.id(), filter.validated())

    fun month(day: LocalDate, filter: Filter) =
        reader.month(actor.id(), day.withDayOfMonth(1), filter.validated())

    fun search(filter: Filter, trash: Boolean) =
        reader.search(actor.id(), filter.validated(), trash, filter.size)

    fun page(filter: Filter, trash: Boolean): TaskPage {
        val rows = reader.search(actor.id(), filter.validated(), trash, filter.size + 1)
        return TaskPage(rows.take(filter.size), rows.size > filter.size)
    }
}
