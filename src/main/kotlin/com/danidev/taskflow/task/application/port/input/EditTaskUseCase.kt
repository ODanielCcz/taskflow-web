package com.danidev.taskflow.task.application.port.input

import com.danidev.taskflow.task.application.command.EditTaskCommand
import com.danidev.taskflow.task.domain.Plan
import com.danidev.taskflow.task.domain.Priority
import java.time.LocalDate
import java.util.UUID

interface EditTaskUseCase {
    fun edit(command: EditTaskCommand)
    fun plan(id: UUID, plan: Plan)
    fun prioritize(id: UUID, priority: Priority, expectedVersion: Long? = null)
    fun reschedule(id: UUID, dueDate: LocalDate?, expectedVersion: Long)
}
