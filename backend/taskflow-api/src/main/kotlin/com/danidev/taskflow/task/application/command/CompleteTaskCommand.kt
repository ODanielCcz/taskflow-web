package com.danidev.taskflow.task.application.command

import java.util.UUID

data class CompleteTaskCommand(
    val id: UUID,
)