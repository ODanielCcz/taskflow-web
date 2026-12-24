package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.port.input.ListTasksUseCase
import com.danidev.taskflow.task.application.port.output.TaskReader
import com.danidev.taskflow.task.application.query.ListTasksQuery
import com.danidev.taskflow.task.application.result.TaskResult
import com.danidev.taskflow.task.application.result.toResult

class ListTasksService(
    private val taskRepository: TaskReader,
    private val currentUser: CurrentUser,
) : ListTasksUseCase {

    override fun execute(
        query: ListTasksQuery,
    ): List<TaskResult> {

        return taskRepository.search(
            ownerId = currentUser.id(),
            status = query.status,
            page = query.page,
            size = query.size,
        ).map { it.toResult() }
    }
}
