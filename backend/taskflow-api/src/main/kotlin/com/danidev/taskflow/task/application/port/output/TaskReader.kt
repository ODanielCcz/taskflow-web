package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.domain.Task
import com.danidev.taskflow.task.domain.TaskStatus
import java.util.UUID

interface TaskReader {
    fun findById(id: UUID, ownerId: UUID): Task?
    fun search(ownerId: UUID, status: TaskStatus?, page: Int, size: Int): List<Task>
}
