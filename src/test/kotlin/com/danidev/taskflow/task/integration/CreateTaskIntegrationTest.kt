package com.danidev.taskflow.task.integration

import com.danidev.taskflow.task.application.command.CreateTaskCommand
import com.danidev.taskflow.task.application.port.input.CreateTaskUseCase
import com.danidev.taskflow.task.application.port.output.TaskRepository
import com.danidev.taskflow.task.application.service.CreateTaskService
import com.danidev.taskflow.task.domain.TaskStatus
import com.danidev.taskflow.task.fixture.fixtureOwner
import com.danidev.taskflow.task.fixture.fixtureUser
import com.danidev.taskflow.task.infrastructure.adapter.output.persistence.InMemoryTaskRepository
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertNotNull
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

class CreateTaskIntegrationTest {

    private lateinit var repository: TaskRepository

    private lateinit var createTaskUseCase: CreateTaskUseCase

    private val expectedId = UUID.fromString(
        "11111111-1111-1111-1111-111111111111"
    )

    private val expectedCreatedAt = Instant.parse(
        "2025-01-01T10:00:00Z"
    )

    @BeforeEach
    fun setUp() {
        repository = InMemoryTaskRepository()

        val clock = Clock.fixed(
            expectedCreatedAt,
            ZoneOffset.UTC,
        )

        createTaskUseCase = CreateTaskService(
            currentUser = fixtureUser,
            taskRepository = repository,
            clock = clock,
            generateId = { expectedId },
        )
    }

    @Test
    fun `should create and retrieve a task successfully`() {
        // Arrange
        val command = CreateTaskCommand(
            title = "Learn Hexagonal Architecture",
            description = "Study ports and adapters",
        )

        // Act
        val createdId = createTaskUseCase.execute(command)

        // Assert
        assertEquals(expectedId, createdId)

        val storedTask = assertNotNull(
            repository.findById(createdId, fixtureOwner)
        )

        assertEquals(createdId, storedTask.id)
        assertEquals(fixtureOwner, storedTask.ownerId)
        assertEquals(command.title, storedTask.title)
        assertEquals(command.description, storedTask.description)
        assertEquals(expectedCreatedAt, storedTask.createdAt)
        assertEquals(TaskStatus.PENDING, storedTask.status)
    }

}