package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.api.event.TaskCompleted
import com.danidev.taskflow.task.domain.Task
import java.util.UUID

data class Completion(val event: TaskCompleted, val successor: Task?)

interface TaskTransitions {
    /** Persist the event, locked task and optional successor in a single transaction. */
    fun complete(id: UUID, actor: UUID, transition: (Task) -> Completion)

    /** Read the active task, apply [change] and commit atomically, serializing edits to the same row. */
    fun update(id: UUID, ownerId: UUID, change: (Task) -> Unit)
}
