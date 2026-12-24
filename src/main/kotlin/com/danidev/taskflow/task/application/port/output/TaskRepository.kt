package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.domain.Task
import java.util.UUID

interface TaskRepository : TaskReader, TaskWriter {
    /** The callback completes the locked task and returns an optional successor. */
    fun complete(id: UUID, actor: UUID, transition: (Task) -> Task?)

    /** Read the active task, apply [change] and commit atomically, serializing edits to the same row. */
    fun update(id: UUID, ownerId: UUID, change: (Task) -> Unit)
}
