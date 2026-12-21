package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.domain.Task
import java.util.UUID

interface TaskWriter {

    fun save(task: Task)

    fun deleteById(id: UUID, ownerId: UUID): Boolean
}