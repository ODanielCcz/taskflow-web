package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.command.ChangeTaskDescriptionCommand
import com.danidev.taskflow.task.application.port.input.ChangeTaskDescriptionUseCase
import com.danidev.taskflow.task.application.port.output.TaskTransitions

class ChangeTaskDescriptionService(
    private val taskRepository: TaskTransitions,
    private val currentUser: CurrentUser,
) : ChangeTaskDescriptionUseCase {

    override fun execute(command: ChangeTaskDescriptionCommand) {
        taskRepository.update(command.id, currentUser.id()) { task ->
            task.changeDescription(command.description)
        }
    }
}
