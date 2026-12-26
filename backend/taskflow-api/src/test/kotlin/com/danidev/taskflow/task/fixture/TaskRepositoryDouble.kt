package com.danidev.taskflow.task.fixture

import com.danidev.taskflow.task.application.TaskPermissions
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.port.output.Completion
import com.danidev.taskflow.task.application.port.output.TaskReader
import com.danidev.taskflow.task.application.port.output.TaskRepository
import com.danidev.taskflow.task.domain.ProjectRole
import com.danidev.taskflow.task.domain.Task
import com.danidev.taskflow.task.domain.TaskStatus
import com.danidev.taskflow.task.infrastructure.adapter.output.persistence.TaskProjectionMapper
import java.util.UUID

interface TaskReaderDouble : TaskReader {
    fun findById(id: UUID, ownerId: UUID): Task?
    fun findAll(ownerId: UUID): List<Task>

    private fun result(task: Task) = TaskProjectionMapper.instance.result(task, TaskPermissions.task(ProjectRole.OWNER))

    override fun readById(id: UUID, ownerId: UUID) = findById(id, ownerId)?.let(::result)

    override fun search(ownerId: UUID, status: TaskStatus?, page: Int, size: Int) =
        findAll(ownerId)
            .filter { status == null || it.status == status }
            .sortedWith(compareByDescending<Task> { it.createdAt }.thenBy { it.id.toString() })
            .drop(page * size)
            .take(size)
            .map(::result)
}

interface TaskRepositoryDouble : TaskReaderDouble, TaskRepository {
    fun save(task: Task)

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
