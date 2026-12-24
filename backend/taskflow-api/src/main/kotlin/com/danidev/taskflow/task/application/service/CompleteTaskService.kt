package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.command.CompleteTaskCommand
import com.danidev.taskflow.task.application.port.input.CompleteTaskUseCase
import com.danidev.taskflow.task.application.port.output.Completion
import com.danidev.taskflow.task.application.port.output.TaskTransitions
import java.time.Clock

class CompleteTaskService(
    private val taskRepository: TaskTransitions,
    private val currentUser: CurrentUser,
    private val clock: Clock = Clock.systemUTC(),
) : CompleteTaskUseCase {

    override fun execute(command: CompleteTaskCommand) {
        taskRepository.complete(command.id, currentUser.id()) { task ->
            val event = task.complete()
            Completion(event, task.nextOccurrence(clock.instant()))
        }
    }
}
