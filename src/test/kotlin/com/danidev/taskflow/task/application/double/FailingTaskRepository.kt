package com.danidev.taskflow.task.application.double

import com.danidev.taskflow.task.application.port.output.TaskRepository
import com.danidev.taskflow.task.domain.Task
import java.util.UUID

class FailingTaskRepository(
    private val failure: RuntimeException
) : TaskRepository {

    override fun save(task: Task) {
        throw failure
    }

    override fun findById(id: UUID, ownerId: UUID): Task? {
        throw failure
    }

    override fun findAll(ownerId: UUID): List<Task> {
        throw failure
    }

    override fun deleteById(id: UUID, ownerId: UUID): Boolean = throw failure
}
