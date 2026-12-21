package com.danidev.taskflow.task.application.port.input

import com.danidev.taskflow.task.application.command.CreateTaskCommand
import java.util.UUID

interface CreateTaskUseCase {

    fun execute(command: CreateTaskCommand): UUID
}