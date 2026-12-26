package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.application.result.TaskResult
import com.danidev.taskflow.task.domain.TaskStatus
import java.util.UUID

interface TaskReader {
    fun readById(id: UUID, ownerId: UUID): TaskResult?
    fun search(ownerId: UUID, status: TaskStatus?, page: Int, size: Int): List<TaskResult>
}
