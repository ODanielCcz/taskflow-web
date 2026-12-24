package com.danidev.taskflow.task.api.event

import java.time.Instant
import java.util.UUID

data class TaskMessage(
    val id: UUID,
    val occurredAt: Instant,
    val event: TaskEvent,
    val schemaVersion: Int,
    val sequence: Long,
    val traceParent: String? = null,
)
