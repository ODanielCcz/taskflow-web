package com.danidev.taskflow.task.api.event

import java.time.Instant
import java.util.UUID

data class TaskMessage(val id: UUID, val occurredAt: Instant, val event: TaskEvent, val schemaVersion: Int)

/** A successful return acknowledges a durable, idempotent projection. */
fun interface TaskEventConsumer {
    fun accept(message: TaskMessage)
}
