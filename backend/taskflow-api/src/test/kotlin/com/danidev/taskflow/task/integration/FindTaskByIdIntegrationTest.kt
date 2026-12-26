package com.danidev.taskflow.task.integration

import com.danidev.taskflow.task.application.TaskCapabilities
import com.danidev.taskflow.task.application.command.CreateTaskCommand
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.port.input.CreateTaskUseCase
import com.danidev.taskflow.task.application.port.input.FindTaskByIdUseCase
import com.danidev.taskflow.task.application.query.FindTaskByIdQuery
import com.danidev.taskflow.task.application.result.TaskResult
import com.danidev.taskflow.task.application.service.CreateTaskService
import com.danidev.taskflow.task.application.service.FindTaskByIdService
import com.danidev.taskflow.task.domain.TaskStatus
import com.danidev.taskflow.task.fixture.fixtureUser
import com.danidev.taskflow.task.infrastructure.adapter.output.persistence.InMemoryTaskRepository
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

class FindTaskByIdIntegrationTest {

    private val repository = InMemoryTaskRepository()
    private val id = UUID(0L, 1L)
    private val createdAt = Instant.parse("2025-01-01T10:00:00Z")
    private val create: CreateTaskUseCase = CreateTaskService(
        currentUser = fixtureUser,
        taskRepository = repository,
        clock = Clock.fixed(createdAt, ZoneOffset.UTC),
        generateId = { id },
    )
    private val find: FindTaskByIdUseCase = FindTaskByIdService(repository, fixtureUser)

    @Test
    fun `should find a created task through the query port`() {
        val command = CreateTaskCommand("Learn Kotlin", "Study queries")
        val createdId = create.execute(command)

        val result = find.execute(FindTaskByIdQuery(createdId))

        val expected = TaskResult(
            id = id,
            title = command.title,
            description = command.description,
            status = TaskStatus.PENDING,
            createdAt = createdAt,
            capabilities = TaskCapabilities(edit = true, reassign = true),
        )
        assertEquals(expected, result)
    }

    @Test
    fun `should report an unknown id even when another task exists`() {
        create.execute(CreateTaskCommand("Learn Kotlin"))
        val missingId = UUID(0L, 2L)

        val exception = assertThrows<TaskNotFoundException> {
            find.execute(FindTaskByIdQuery(missingId))
        }

        assertEquals(missingId, exception.taskId)
    }
}
