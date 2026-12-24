package com.danidev.taskflow.task.application.query

import com.danidev.taskflow.task.application.exception.InvalidTaskFilter
import com.danidev.taskflow.task.domain.Priority
import com.danidev.taskflow.task.domain.TaskStatus
import java.time.LocalDate
import java.util.UUID

data class Filter(
    val q: String = "",
    val priority: Priority? = null,
    val category: String? = null,
    val tag: String? = null,
    val dueBefore: LocalDate? = null,
    val status: TaskStatus? = null,
    val page: Int = 0,
    val size: Int = 20,
    val agenda: LocalDate? = null,
    val after: LocalDate? = null,
    val on: LocalDate? = null,
    val projectId: UUID? = null,
    val unassigned: Boolean = false,
) {
    fun validated(): Filter {
        validatePage(page, size)
        if (unassigned && projectId != null) throw InvalidTaskFilter()
        if (q.length > 250 || listOfNotNull(q, tag, category).any { '\u0000' in it } ||
            listOfNotNull(agenda, after, on).size > 1
        ) throw InvalidTaskFilter()
        return this
    }
}
