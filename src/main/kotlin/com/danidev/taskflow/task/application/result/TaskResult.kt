package com.danidev.taskflow.task.application.result

import com.danidev.taskflow.task.domain.Task
import com.danidev.taskflow.task.domain.TaskStatus
import java.time.Instant
import java.util.UUID

data class TaskResult(
    val id: UUID,
    val title: String,
    val description: String?,
    val status: TaskStatus,
    val createdAt: Instant,
)

internal fun Task.toResult(): TaskResult = TaskResult(
    id = id,
    title = title,
    description = description,
    status = status,
    createdAt = createdAt,
)
