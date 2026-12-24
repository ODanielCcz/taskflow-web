package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.domain.Task

/** Composite contract for persistence adapters. Use cases request individual capabilities. */
interface TaskRepository : TaskReader, TaskWriter, TaskTransitions {
    fun save(task: Task)
}
