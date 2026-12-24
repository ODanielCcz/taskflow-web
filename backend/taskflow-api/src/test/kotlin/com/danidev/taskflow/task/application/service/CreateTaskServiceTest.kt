package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.task.application.command.CreateTaskCommand
import com.danidev.taskflow.task.application.double.FailingTaskRepository
import com.danidev.taskflow.task.application.double.TaskRepositorySpy
import com.danidev.taskflow.task.application.port.output.TaskWriter
import com.danidev.taskflow.task.domain.exception.BlankTaskTitleException
import com.danidev.taskflow.task.domain.exception.TaskTitleTooLongException
import com.danidev.taskflow.task.fixture.fixtureUser
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

class CreateTaskServiceTest {

    private lateinit var repository: TaskRepositorySpy

    private lateinit var service: CreateTaskService

    private val expectedId = UUID.fromString(
        "11111111-1111-1111-1111-111111111111"
    )

    private val expectedCreatedAt = Instant.parse(
        "2025-01-01T10:00:00Z"
    )

    @BeforeEach
    fun setUp() {
        repository = TaskRepositorySpy()
        service = createService()
    }

    @Test
    fun `should create task using the injected clock`() {
        // Arrange
        val command = CreateTaskCommand(
            title = "Learn Hexagonal Architecture",
            description = "Study dependency injection",
        )

        // Act
        service.execute(command)

        // Assert
        val savedTask = repository.savedTasks.single()

        assertEquals(expectedCreatedAt, savedTask.createdAt)
    }

    @Test
    fun `should save exactly one task`() {
        // Arrange
        val command = CreateTaskCommand(
            title = "Learn Kotlin",
        )

        // Act
        service.execute(command)

        // Assert
        assertEquals(1, repository.savedTasks.size)
    }

    @Test
    fun `should return the generated task id`() {
        // Arrange
        val command = CreateTaskCommand(
            title = "Learn Kotlin",
        )

        // Act
        val result = service.execute(command)

        // Assert
        val savedTask = repository.savedTasks.single()

        assertEquals(expectedId, result)
        assertEquals(expectedId, savedTask.id)
    }

    @Test
    fun `should save task with command title and description`() {
        // Arrange
        val command = CreateTaskCommand(
            title = "Learn Kotlin",
            description = "Study Kotlin fundamentals",
        )

        // Act
        service.execute(command)

        // Assert
        val savedTask = repository.savedTasks.single()

        assertEquals(command.title, savedTask.title)
        assertEquals(command.description, savedTask.description)
    }

    @Test
    fun `should save task without description`() {
        // Arrange
        val command = CreateTaskCommand(
            title = "Learn Kotlin",
        )

        // Act
        service.execute(command)

        // Assert
        val savedTask = repository.savedTasks.single()

        assertNull(savedTask.description)
    }

    @ParameterizedTest
    @ValueSource(strings = ["", " ", "\t", "\n"])
    fun `should not save task when title is blank`(title: String) {
        // Arrange
        val command = CreateTaskCommand(
            title = title,
        )

        // Act
        assertThrows<BlankTaskTitleException> {
            service.execute(command)
        }

        // Assert
        assertTrue(repository.savedTasks.isEmpty())
    }

    @Test
    fun `should not save task when title exceeds maximum length`() {
        // Arrange
        val command = CreateTaskCommand(
            title = "A".repeat(151),
        )

        // Act
        val exception = assertThrows<TaskTitleTooLongException> {
            service.execute(command)
        }

        // Assert
        assertEquals(150, exception.maxLength)
        assertTrue(repository.savedTasks.isEmpty())
    }

    @Test
    fun `should propagate repository failure when saving task`() {
        // Arrange
        val expectedFailure = RuntimeException(
            "Database unavailable"
        )

        val failingRepository = FailingTaskRepository(
            failure = expectedFailure,
        )

        val serviceWithFailingRepository = createService(
            taskRepository = failingRepository,
        )

        val command = CreateTaskCommand(
            title = "Learn Kotlin",
        )

        // Act
        val exception = assertThrows<RuntimeException> {
            serviceWithFailingRepository.execute(command)
        }

        // Assert
        assertSame(expectedFailure, exception)
    }

    @Test
    fun `should generate a new id for each task creation`() {
        // Arrange
        val firstId = expectedId

        val secondId = UUID.fromString(
            "22222222-2222-2222-2222-222222222222"
        )

        val expectedIds = listOf(firstId, secondId)
        val idIterator = expectedIds.iterator()

        val serviceWithSequentialIds = createService(
            generateId = { idIterator.next() },
        )

        val firstCommand = CreateTaskCommand(
            title = "Learn Kotlin",
        )

        val secondCommand = CreateTaskCommand(
            title = "Learn Hexagonal Architecture",
        )

        // Act
        val firstResult = serviceWithSequentialIds.execute(firstCommand)
        val secondResult = serviceWithSequentialIds.execute(secondCommand)

        // Assert
        assertEquals(firstId, firstResult)
        assertEquals(secondId, secondResult)

        assertEquals(
            expectedIds,
            repository.savedTasks.map { it.id },
        )

        assertFalse(idIterator.hasNext())
    }

    private fun createService(
        taskRepository: TaskWriter = repository,
        clock: Clock = Clock.fixed(expectedCreatedAt, ZoneOffset.UTC),
        generateId: () -> UUID = { expectedId },
    ): CreateTaskService = CreateTaskService(
        currentUser = fixtureUser,
        taskRepository = taskRepository,
        clock = clock,
        generateId = generateId,
    )
}