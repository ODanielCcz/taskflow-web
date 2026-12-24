package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.command.RenameTaskCommand
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.port.input.RenameTaskUseCase
import com.danidev.taskflow.task.application.port.output.TaskRepository

class RenameTaskService(
    private val taskRepository: TaskRepository,
    private val currentUser: CurrentUser,
) : RenameTaskUseCase {

    override fun execute(command: RenameTaskCommand) {
        taskRepository.update(command.id, currentUser.id()) { task ->
            task.rename(command.title)
        }
    }
}
