package com.danidev.taskflow.task.application.port.input

import com.danidev.taskflow.task.application.command.ChangeTaskDescriptionCommand

interface ChangeTaskDescriptionUseCase {

    fun execute(command: ChangeTaskDescriptionCommand)
}