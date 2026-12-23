package com.danidev.taskflow.task.application

import com.danidev.taskflow.task.application.port.output.CurrentUser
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

data class TaskPage(val items: List<Map<String, Any?>>, val hasMore: Boolean)

interface DashboardReader {
    fun counters(owner: UUID, day: LocalDate): Counters
    fun month(owner: UUID, start: LocalDate, filter: Filter): Map<String, Long>
    fun page(owner: UUID, filter: Filter, trash: Boolean): List<Map<String, Any?>>
}

class Dashboard(private val actor: CurrentUser, private val reader: DashboardReader) {
    fun counters(day: LocalDate) = reader.counters(actor.id(), day)
    fun month(day: LocalDate, filter: Filter) = reader.month(actor.id(), day.withDayOfMonth(1), filter)
    fun page(filter: Filter, trash: Boolean): TaskPage {
        val rows = reader.page(actor.id(), filter, trash)
        return TaskPage(rows.take(filter.size), rows.size > filter.size)
    }
}
