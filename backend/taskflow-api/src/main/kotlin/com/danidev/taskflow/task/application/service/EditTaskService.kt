package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.command.EditTaskCommand
import com.danidev.taskflow.task.application.command.TaskDraft
import com.danidev.taskflow.task.application.exception.TaskChangedException
import com.danidev.taskflow.task.application.port.input.EditTaskUseCase
import com.danidev.taskflow.task.application.port.output.TaskTransitions
import com.danidev.taskflow.task.domain.Plan
import com.danidev.taskflow.task.domain.Priority
import java.time.LocalDate
import java.util.UUID

class EditTaskService(
    private val tasks: TaskTransitions,
    private val actor: CurrentUser,
) : EditTaskUseCase {
    override fun edit(command: EditTaskCommand) {
        tasks.update(command.id, actor.id()) { task ->
            checkVersion(task.version, command.expectedVersion)
            if (command.expected != null && command.expected != TaskDraft(task.title, task.description, task.plan)) {
                throw TaskChangedException()
            }
            task.rename(command.draft.title)
            task.changeDescription(command.draft.description)
            task.changePlan(command.draft.plan)
        }
    }

    override fun plan(id: UUID, plan: Plan) {
        tasks.update(id, actor.id()) { it.changePlan(plan) }
    }

    override fun prioritize(id: UUID, priority: Priority, expectedVersion: Long?) {
        tasks.update(id, actor.id()) {
            checkVersion(it.version, expectedVersion)
            it.changePlan(it.plan.copy(priority = priority))
        }
    }

    override fun reschedule(id: UUID, dueDate: LocalDate?, expectedVersion: Long) {
        tasks.update(id, actor.id()) {
            checkVersion(it.version, expectedVersion)
            it.changePlan(it.plan.copy(dueDate = dueDate))
        }
    }

    private fun checkVersion(current: Long, expected: Long?) {
        if (expected != null && current != expected) throw TaskChangedException()
    }
}
