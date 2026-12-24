package com.danidev.taskflow.task.application.exception

import java.util.UUID

class TaskNotFoundException(
    val taskId: UUID,
) : TaskApplicationException(
    "Task with id $taskId was not found"
)