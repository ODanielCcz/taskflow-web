package com.danidev.taskflow.task.domain.exception

sealed class TaskDomainException(
    message: String,
) : RuntimeException(message)

class InvalidTaskText : TaskDomainException("El texto contiene un carácter no permitido")

class InvalidPlan(message: String) : TaskDomainException(message)
