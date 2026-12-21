package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.task.application.double.FailingTaskRepository
import com.danidev.taskflow.task.application.double.TaskRepositoryStub
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.query.FindTaskByIdQuery
import com.danidev.taskflow.task.domain.TaskStatus
import com.danidev.taskflow.task.fixture.createTask
import com.danidev.taskflow.task.fixture.fixtureUser
import java.util.UUID
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

class FindTaskByIdServiceTest {

    @Test
    fun `should return task information when task exists`() {
        // Arrange
        val task = createTask(
            title = "Learn Kotlin",
            description = "Study Kotlin fundamentals",
        )

        val repository = TaskRepositoryStub(task)
        val service = FindTaskByIdService(repository, fixtureUser)

        val query = FindTaskByIdQuery(
            id = task.id,
        )

        // Act
        val result = service.execute(query)

        // Assert
        assertEquals(task.id, result.id)
        assertEquals(task.title, result.title)
        assertEquals(task.description, result.description)
        assertEquals(task.status, result.status)
        assertEquals(task.createdAt, result.createdAt)
    }

    @Test
    fun `should preserve completed status when finding task`() {
        val task = createTask()
        task.complete()
        val service = FindTaskByIdService(TaskRepositoryStub(task), fixtureUser)

        val result = service.execute(FindTaskByIdQuery(task.id))

        assertEquals(TaskStatus.COMPLETED, result.status)
    }

    @Test
    fun `should return null description when task has no description`() {
        val task = createTask(description = null)
        val service = FindTaskByIdService(TaskRepositoryStub(task), fixtureUser)

        val result = service.execute(FindTaskByIdQuery(task.id))

        assertNull(result.description)
    }

    @Test
    fun `should report the requested id when task does not exist`() {
        val service = FindTaskByIdService(TaskRepositoryStub(), fixtureUser)
        val query = FindTaskByIdQuery(UUID.randomUUID())

        val exception = assertThrows<TaskNotFoundException> {
            service.execute(query)
        }

        assertEquals(query.id, exception.taskId)
    }

    @Test
    fun `should propagate repository failure when finding task`() {
        val failure = RuntimeException("Database unavailable")
        val service = FindTaskByIdService(FailingTaskRepository(failure), fixtureUser)

        val exception = assertThrows<RuntimeException> {
            service.execute(FindTaskByIdQuery(UUID.randomUUID()))
        }

        assertSame(failure, exception)
    }

    @Test
    fun `should not modify task when executing query`() {
        val task = createTask(title = "Original title", description = "Original description")
        val service = FindTaskByIdService(TaskRepositoryStub(task), fixtureUser)

        service.execute(FindTaskByIdQuery(task.id))

        assertEquals("Original title", task.title)
        assertEquals("Original description", task.description)
        assertEquals(TaskStatus.PENDING, task.status)
    }
}
