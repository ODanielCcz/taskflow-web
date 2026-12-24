package com.danidev.taskflow.task.application.double

import com.danidev.taskflow.task.domain.Task
import com.danidev.taskflow.task.fixture.TaskReaderDouble
import java.util.UUID

class TaskRepositoryStub(
    vararg tasks: Task,
) : TaskReaderDouble {

    private val tasks = tasks.toList()

    override fun findById(id: UUID, ownerId: UUID): Task? {
        return tasks.firstOrNull { it.ownerId == ownerId && it.id == id }
    }

    override fun findAll(ownerId: UUID): List<Task> {
        return tasks.filter { it.ownerId == ownerId }
    }
}
