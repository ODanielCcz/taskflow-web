package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.domain.Task
import java.util.UUID

interface TaskWriter {

    /** Resolve ownership and reserve a retry key in the same transaction. Never replace an existing ID. */
    fun create(actor: UUID, projectId: UUID?, key: UUID?, build: (UUID) -> Task): UUID

    fun deleteById(id: UUID, ownerId: UUID): Boolean
}
