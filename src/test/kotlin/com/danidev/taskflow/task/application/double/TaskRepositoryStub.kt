package com.danidev.taskflow.task.application.double

import com.danidev.taskflow.task.application.port.output.TaskReader
import com.danidev.taskflow.task.domain.Task
import java.util.UUID

class TaskRepositoryStub(
    vararg tasks: Task,
) : TaskReader {

    private val tasks = tasks.toList()

    override fun findById(id: UUID, ownerId: UUID): Task? {
        return tasks.firstOrNull { it.ownerId == ownerId && it.id == id }
    }

    override fun findAll(ownerId: UUID): List<Task> {
        return tasks.filter { it.ownerId == ownerId }
    }
}