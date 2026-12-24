package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.domain.Plan
import com.danidev.taskflow.task.domain.Priority
import com.danidev.taskflow.task.domain.Recurrence
import java.util.UUID
import java.sql.ResultSet
import java.time.LocalDate

internal fun ResultSet.readPlan() = Plan(
    priority = Priority.valueOf(getString("priority")),
    dueDate = getObject("due_date", LocalDate::class.java),
    category = getString("category"),
    tags = readTags(),
    projectId = getObject("project_id", UUID::class.java),
    recurrence = getString("recurrence")?.let(Recurrence::valueOf),
)

private fun ResultSet.readTags(): Set<String> {
    val tags = getArray("tags")
    return try {
        (tags.array as Array<*>).mapTo(linkedSetOf()) { it as String }
    } finally {
        tags.free()
    }
}
