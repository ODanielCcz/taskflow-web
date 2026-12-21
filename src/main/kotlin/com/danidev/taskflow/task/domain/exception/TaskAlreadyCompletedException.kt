package com.danidev.taskflow.task.domain.exception

import java.util.UUID

class TaskAlreadyCompletedException(
    val taskId: UUID
) : TaskDomainException(
    "Task is already completed"
)