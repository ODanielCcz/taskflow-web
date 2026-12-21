package com.danidev.taskflow.task.application.command

import java.util.UUID

data class ChangeTaskDescriptionCommand(
    val id: UUID,
    val description: String?,
)