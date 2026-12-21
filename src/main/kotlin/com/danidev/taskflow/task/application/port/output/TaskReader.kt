package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.domain.Task
import com.danidev.taskflow.task.domain.TaskStatus
import java.util.UUID

interface TaskReader {

    fun findById(id: UUID, ownerId: UUID): Task?

    fun findAll(ownerId: UUID): List<Task>

    fun search(
        ownerId: UUID,
        status: TaskStatus?,
        page: Int,
        size: Int,
    ): List<Task> {
        return findAll(ownerId)
            .filter {
                status == null || it.status == status
            }
            .sortedWith(
                compareByDescending<Task> { it.createdAt }
                    .thenBy { it.id.toString() }
            )
            .drop(page * size)
            .take(size)
    }
}