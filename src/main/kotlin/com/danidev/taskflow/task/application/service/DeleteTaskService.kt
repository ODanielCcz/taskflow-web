package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.command.DeleteTaskCommand
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.port.input.DeleteTaskUseCase
import com.danidev.taskflow.task.application.port.output.TaskRepository

class DeleteTaskService(
    private val taskRepository: TaskRepository,
    private val currentUser: CurrentUser,
) : DeleteTaskUseCase {

    override fun execute(command: DeleteTaskCommand) {
        if (!taskRepository.deleteById(command.id, currentUser.id())) {
            throw TaskNotFoundException(command.id)
        }
    }
}
