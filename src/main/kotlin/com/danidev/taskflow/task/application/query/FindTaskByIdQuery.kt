package com.danidev.taskflow.task.application.query

import java.util.UUID

data class FindTaskByIdQuery(
    val id: UUID,
)