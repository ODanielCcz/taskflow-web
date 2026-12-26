package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.TaskPermissions
import com.danidev.taskflow.task.application.TaskSummary
import com.danidev.taskflow.task.domain.Plan
import com.danidev.taskflow.task.domain.Priority
import com.danidev.taskflow.task.domain.ProjectRole
import com.danidev.taskflow.task.domain.Recurrence
import com.danidev.taskflow.task.domain.TaskStatus
import java.sql.ResultSet
import java.time.LocalDate
import java.util.UUID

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

internal fun ResultSet.summary(plan: Plan = readPlan()): TaskSummary {
    return TaskProjectionMapper.instance.summary(
        id = getObject("id", UUID::class.java),
        title = getString("title"),
        description = getString("description"),
        status = TaskStatus.valueOf(getString("status")),
        plan = plan,
        version = getLong("version"),
        capabilities = taskCapabilities(),
    )
}

internal fun ResultSet.taskCapabilities() = TaskPermissions.task(ProjectRole.valueOf(getString("access_role")))
