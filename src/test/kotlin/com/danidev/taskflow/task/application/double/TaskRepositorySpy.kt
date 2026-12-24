package com.danidev.taskflow.task.application.double

import com.danidev.taskflow.task.application.port.output.TaskWriter
import com.danidev.taskflow.task.domain.Task
import java.util.UUID

class TaskRepositorySpy : TaskWriter {

    private val recordedTasks = mutableListOf<Task>()

    val savedTasks: List<Task>
        get() = recordedTasks.toList()

    override fun create(actor: UUID, projectId: UUID?, key: UUID?, build: (UUID) -> Task): UUID =
        build(actor).also(::save).id

    override fun save(task: Task) {
        recordedTasks.add(task)
    }

    override fun deleteById(id: java.util.UUID, ownerId: java.util.UUID): Boolean = error("Unexpected deleteById")
}
