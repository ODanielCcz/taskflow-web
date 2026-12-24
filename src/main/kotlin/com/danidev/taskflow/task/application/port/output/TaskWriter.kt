package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.domain.Task
import java.util.UUID

interface TaskWriter {

    /** Resolve ownership and reserve a retry key in the same transaction as the insert. */
    fun create(actor: UUID, projectId: UUID?, key: UUID?, build: (UUID) -> Task): UUID

    fun save(task: Task)

    fun deleteById(id: UUID, ownerId: UUID): Boolean
}