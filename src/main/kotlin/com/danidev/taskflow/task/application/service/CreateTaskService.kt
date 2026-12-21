package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.task.application.command.CreateTaskCommand
import com.danidev.taskflow.task.application.port.input.CreateTaskUseCase
import com.danidev.taskflow.task.application.port.output.CurrentUser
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

    override fun execute(command: CreateTaskCommand): UUID {
        val task = Task(
            id = generateId(),
            ownerId = currentUser.id(),
            title = command.title,
            description = command.description,
            createdAt = Instant.now(clock),
        )

        taskRepository.save(task)

        return task.id
    }

}