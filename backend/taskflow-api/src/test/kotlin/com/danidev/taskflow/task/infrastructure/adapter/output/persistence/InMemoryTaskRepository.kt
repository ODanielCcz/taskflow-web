package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.domain.Task
import com.danidev.taskflow.task.fixture.TaskRepositoryDouble
import java.util.UUID

class InMemoryTaskRepository : TaskRepositoryDouble {

    private val tasks = mutableMapOf<UUID, TaskSnapshot>()

    override fun save(task: Task) {
        val existing = tasks[task.id]
        require(existing == null || existing.ownerId == task.ownerId)
        val snapshot = task.toSnapshot()
        tasks[task.id] = if (existing == null) snapshot else snapshot.copy(version = existing.version + 1)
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
