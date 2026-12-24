package com.danidev.taskflow.task.fixture

import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.port.output.Completion
import com.danidev.taskflow.task.application.port.output.TaskReader
import com.danidev.taskflow.task.application.port.output.TaskRepository
import com.danidev.taskflow.task.domain.Task
import com.danidev.taskflow.task.domain.TaskStatus
import java.util.UUID

interface TaskReaderDouble : TaskReader {
    fun findAll(ownerId: UUID): List<Task>

    override fun search(ownerId: UUID, status: TaskStatus?, page: Int, size: Int) =
        findAll(ownerId)
            .filter { status == null || it.status == status }
            .sortedWith(compareByDescending<Task> { it.createdAt }.thenBy { it.id.toString() })
            .drop(page * size)
            .take(size)
}

interface TaskRepositoryDouble : TaskReaderDouble, TaskRepository {
    override fun create(actor: UUID, projectId: UUID?, key: UUID?, build: (UUID) -> Task): UUID =
        build(actor).also(::save).id

    override fun complete(id: UUID, actor: UUID, transition: (Task) -> Completion) {
        val task = findById(id, actor) ?: throw TaskNotFoundException(id)
        val next = transition(task).successor
        save(task)
        next?.let(::save)
    }

    override fun update(id: UUID, ownerId: UUID, change: (Task) -> Unit) {
        val task = findById(id, ownerId) ?: throw TaskNotFoundException(id)
        change(task)
        save(task)
    }
}
