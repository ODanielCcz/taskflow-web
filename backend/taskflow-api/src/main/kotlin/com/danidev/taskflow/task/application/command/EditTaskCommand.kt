package com.danidev.taskflow.task.application.command

import com.danidev.taskflow.task.domain.Plan
import java.util.UUID

data class TaskDraft(val title: String, val description: String?, val plan: Plan)

data class EditTaskCommand(
    val id: UUID,
    val draft: TaskDraft,
    val expected: TaskDraft?,
    val expectedVersion: Long? = null,
)
