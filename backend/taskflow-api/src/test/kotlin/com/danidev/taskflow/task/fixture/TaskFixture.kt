package com.danidev.taskflow.task.fixture

import com.danidev.taskflow.task.application.port.output.TaskWriter
import com.danidev.taskflow.task.domain.Task
import java.time.Instant
import java.util.UUID

internal val fixtureOwner = UUID(0, 123)

/** Test setup uses the same ownership checks and insert as the application. */
internal fun TaskWriter.insertFixture(task: Task) = create(task.ownerId, task.plan.projectId, null) { task }

internal val fixtureUser = com.danidev.taskflow.shared.application.port.output.CurrentUser { fixtureOwner }

internal fun createTask(
    id: UUID = UUID.randomUUID(),
    title: String = "Learn Kotlin",
    description: String? = "Study Kotlin fundamentals",
    ownerId: UUID = fixtureOwner,
    createdAt: Instant = Instant.parse("2025-01-01T10:00:00Z"),
): Task {
    return Task(
        id = id,
        ownerId = ownerId,
        title = title,
        description = description,
        createdAt = createdAt,
    )
}
