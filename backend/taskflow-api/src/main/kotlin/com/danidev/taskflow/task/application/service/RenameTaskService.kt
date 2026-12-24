package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.command.RenameTaskCommand
import com.danidev.taskflow.task.application.port.input.RenameTaskUseCase
import com.danidev.taskflow.task.application.port.output.TaskTransitions

class RenameTaskService(
    private val taskRepository: TaskTransitions,
    private val currentUser: CurrentUser,
) : RenameTaskUseCase {

    override fun execute(command: RenameTaskCommand) {
        taskRepository.update(command.id, currentUser.id()) { task ->
            task.rename(command.title)
        }
    }
}
