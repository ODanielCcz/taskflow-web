package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.port.output.TaskRepository
import com.danidev.taskflow.task.domain.Task
import java.util.UUID

class InMemoryTaskRepository : TaskRepository {

    private val tasks = mutableMapOf<UUID, TaskSnapshot>()

    override fun save(task: Task) {
        val existing = tasks[task.id]
        require(existing == null || existing.ownerId == task.ownerId)
        tasks[task.id] = task.toSnapshot()
    }

    override fun findById(id: UUID, ownerId: UUID): Task? {
        return tasks[id]?.takeIf { it.ownerId == ownerId }?.toDomain()
    }

    override fun findAll(ownerId: UUID): List<Task> {
        return tasks.values.filter { it.ownerId == ownerId }.map { it.toDomain() }
    }

    override fun deleteById(id: UUID, ownerId: UUID): Boolean {
        if (tasks[id]?.ownerId != ownerId) return false
        return tasks.remove(id) != null
    }
}