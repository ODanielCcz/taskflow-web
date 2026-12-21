package com.danidev.taskflow.task.domain.exception

sealed class TaskDomainException(
    message: String,
) : RuntimeException(message)