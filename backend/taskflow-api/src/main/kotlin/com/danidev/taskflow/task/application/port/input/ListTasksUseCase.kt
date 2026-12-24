package com.danidev.taskflow.task.application.port.input

import com.danidev.taskflow.task.application.query.ListTasksQuery
import com.danidev.taskflow.task.application.result.TaskResult

interface ListTasksUseCase {

    fun execute(query: ListTasksQuery): List<TaskResult>
}