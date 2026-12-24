package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.command.CompleteTaskCommand
import java.time.Clock
import com.danidev.taskflow.task.application.port.input.CompleteTaskUseCase
import com.danidev.taskflow.task.application.port.output.TaskRepository

class CompleteTaskService(
    private val taskRepository: TaskRepository,
    private val currentUser: CurrentUser,
    private val clock: Clock = Clock.systemUTC(),
) : CompleteTaskUseCase {

    override fun execute(command: CompleteTaskCommand) {
        taskRepository.complete(command.id, currentUser.id()) { task ->
            task.complete()
            task.nextOccurrence(clock.instant())
        }
    }
}
