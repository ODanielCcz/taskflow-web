package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.domain.Task
import java.util.UUID

interface TaskRepository : TaskReader, TaskWriter {

    fun update(
        id: UUID,
        ownerId: UUID,
        change: (Task) -> Unit,
    ) {
        val task = findById(id, ownerId)
            ?: throw TaskNotFoundException(id)

        change(task)

        save(task)
    }
}