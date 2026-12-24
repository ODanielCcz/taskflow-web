package com.danidev.taskflow.task.domain.exception

class TaskTitleTooLongException(
    val maxLength: Int,
) : TaskDomainException(
    "Task title must not exceed $maxLength characters"
)