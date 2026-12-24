package com.danidev.taskflow.task.application.command

import java.util.UUID

data class DeleteTaskCommand(
    val id: UUID,
)