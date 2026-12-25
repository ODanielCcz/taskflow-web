package com.danidev.taskflow.task.application.query

import java.time.Instant
import java.time.LocalDate
import java.util.UUID

data class TaskPageQuery(val actor: UUID, val filter: Filter, val trash: Boolean)

// Due date precedes the creation time only when ordering upcoming tasks.
data class PagePosition(val createdAt: Instant, val id: UUID, val dueDate: LocalDate?)
