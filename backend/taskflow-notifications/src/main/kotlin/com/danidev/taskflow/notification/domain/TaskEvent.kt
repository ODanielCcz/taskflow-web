package com.danidev.taskflow.notification.domain

import java.time.Instant
import java.util.UUID

/** Public v1 facts. A consumer must resolve permission and content at delivery time. */
sealed interface TaskEvent {
    val taskId: UUID
}

data class TaskCompleted(override val taskId: UUID) : TaskEvent

data class ReminderScheduled(
    override val taskId: UUID,
    val reminderId: UUID,
    val dueAt: Instant,
) : TaskEvent

data class ReminderCancelled(override val taskId: UUID, val reminderId: UUID) : TaskEvent

data class TaskMessage(
    val id: UUID,
    val occurredAt: Instant,
    val event: TaskEvent,
    val schemaVersion: Int,
    val sequence: Long,
)
