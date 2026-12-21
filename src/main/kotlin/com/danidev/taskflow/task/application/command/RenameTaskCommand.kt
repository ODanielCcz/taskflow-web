package com.danidev.taskflow.task.application.command

import java.util.UUID

data class RenameTaskCommand(
    val id: UUID,
    val title: String,
)