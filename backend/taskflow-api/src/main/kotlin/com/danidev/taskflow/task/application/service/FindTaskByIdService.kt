package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.port.input.FindTaskByIdUseCase
import com.danidev.taskflow.task.application.port.output.TaskReader
import com.danidev.taskflow.task.application.query.FindTaskByIdQuery
import com.danidev.taskflow.task.application.result.TaskResult

class FindTaskByIdService(
    private val taskRepository: TaskReader,
    private val currentUser: CurrentUser,
) : FindTaskByIdUseCase {

    override fun execute(query: FindTaskByIdQuery): TaskResult {
        return taskRepository.readById(query.id, currentUser.id())
            ?: throw TaskNotFoundException(query.id)
    }
}
