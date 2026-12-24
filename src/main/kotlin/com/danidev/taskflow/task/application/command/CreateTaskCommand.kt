package com.danidev.taskflow.task.application.command

import com.danidev.taskflow.task.domain.Plan
import java.util.UUID

data class CreateTaskCommand(
    val title: String,
    val description: String? = null,
    val plan: Plan = Plan(),
    val requestKey: UUID? = null,
)
