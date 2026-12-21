package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.task.application.command.CompleteTaskCommand
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.port.input.CompleteTaskUseCase
import com.danidev.taskflow.task.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.port.output.TaskRepository

class CompleteTaskService(
    private val taskRepository: TaskRepository,
    private val currentUser: CurrentUser,
) : CompleteTaskUseCase {

    override fun execute(command: CompleteTaskCommand) {
        taskRepository.update(command.id, currentUser.id()) { task ->
            task.complete()
        }
    }
}