package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.domain.Plan
import com.danidev.taskflow.task.domain.Task
import com.danidev.taskflow.task.domain.TaskStatus
import java.time.Instant
import java.util.UUID

internal data class TaskSnapshot(
    val id: UUID,
    val ownerId: UUID,
    val title: String,
    val description: String?,
    val createdAt: Instant,
    val status: TaskStatus,
    val plan: Plan,
    val version: Long,
    val monthlyAnchor: Int?,
)

internal fun Task.toSnapshot(): TaskSnapshot =
    TaskSnapshot(
        id = id,
        ownerId = ownerId,
        title = title,
        description = description,
        createdAt = createdAt,
        status = status,
        plan = plan,
        version = version,
        monthlyAnchor = monthlyAnchor,
    )

internal fun TaskSnapshot.toDomain(): Task =
    Task.restore(
        id = id,
        ownerId = ownerId,
        title = title,
        description = description,
        createdAt = createdAt,
        status = status,
        plan = plan,
        version = version,
        anchor = monthlyAnchor,
    )
