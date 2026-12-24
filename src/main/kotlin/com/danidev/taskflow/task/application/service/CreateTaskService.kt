package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.command.CreateTaskCommand
import com.danidev.taskflow.task.application.port.input.CreateTaskUseCase
import com.danidev.taskflow.task.application.port.output.TaskWriter
import com.danidev.taskflow.task.domain.Task
import java.time.Clock
import java.time.Instant
import java.util.UUID

class CreateTaskService(
    private val taskRepository: TaskWriter,
    private val currentUser: CurrentUser,
    private val clock: Clock,
    private val generateId: () -> UUID,
) : CreateTaskUseCase {

    override fun execute(command: CreateTaskCommand): UUID =
        taskRepository.create(currentUser.id(), command.plan.projectId, command.requestKey) { owner ->
            Task(
                id = generateId(),
                ownerId = owner,
                title = command.title,
                description = command.description,
                plan = command.plan,
                createdAt = Instant.now(clock),
            )
        }

}
