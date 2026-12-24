package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.application.Counters
import com.danidev.taskflow.task.application.Stats
import com.danidev.taskflow.task.application.TaskSummary
import com.danidev.taskflow.task.application.query.Filter
import java.time.LocalDate
import java.util.UUID

interface DashboardReader {
    fun counters(owner: UUID, day: LocalDate, filter: Filter): Counters
    fun stats(owner: UUID, filter: Filter): Stats
    fun month(owner: UUID, start: LocalDate, filter: Filter): Map<String, Long>
    fun search(owner: UUID, filter: Filter, trash: Boolean, limit: Int): List<TaskSummary>
}
