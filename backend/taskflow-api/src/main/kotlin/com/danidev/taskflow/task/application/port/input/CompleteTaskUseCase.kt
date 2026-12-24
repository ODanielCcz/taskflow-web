package com.danidev.taskflow.task.application.port.input

import com.danidev.taskflow.task.application.command.CompleteTaskCommand

interface CompleteTaskUseCase {

    fun execute(command: CompleteTaskCommand)
}