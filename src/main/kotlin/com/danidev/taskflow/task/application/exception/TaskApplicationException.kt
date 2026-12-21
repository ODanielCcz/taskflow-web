package com.danidev.taskflow.task.application.exception

sealed class TaskApplicationException(
    message: String,
) : RuntimeException(message)