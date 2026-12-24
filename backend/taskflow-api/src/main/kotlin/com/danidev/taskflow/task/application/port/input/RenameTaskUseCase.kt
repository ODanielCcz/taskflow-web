package com.danidev.taskflow.task.application.port.input

import com.danidev.taskflow.task.application.command.RenameTaskCommand

interface RenameTaskUseCase {

    fun execute(command: RenameTaskCommand)
}