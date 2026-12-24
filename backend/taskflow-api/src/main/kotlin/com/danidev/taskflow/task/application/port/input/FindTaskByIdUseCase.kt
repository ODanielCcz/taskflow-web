package com.danidev.taskflow.task.application.port.input

import com.danidev.taskflow.task.application.query.FindTaskByIdQuery
import com.danidev.taskflow.task.application.result.TaskResult

interface FindTaskByIdUseCase {

    fun execute(query: FindTaskByIdQuery): TaskResult
}