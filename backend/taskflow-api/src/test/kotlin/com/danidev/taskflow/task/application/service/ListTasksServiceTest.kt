package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.task.application.double.FailingTaskRepository
import com.danidev.taskflow.task.application.double.TaskRepositoryStub
import com.danidev.taskflow.task.application.query.ListTasksQuery
import com.danidev.taskflow.task.application.result.TaskResult
import com.danidev.taskflow.task.domain.Task
import com.danidev.taskflow.task.domain.TaskStatus
import com.danidev.taskflow.task.fixture.createTask
import com.danidev.taskflow.task.fixture.fixtureUser
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

class ListTasksServiceTest {

    @Test
    fun `should return an empty list when there are no tasks`() {
        // Arrange
        val service = createService()
        val query = ListTasksQuery()

        // Act
        val result = service.execute(query)

        // Assert
        assertTrue(result.isEmpty())
    }

    @Test
    fun `should return a task when one task exists`() {
        // Arrange
        val task = createTask()

        val service = createService(task)
        val query = ListTasksQuery()

        // Act
        val result = service.execute(query)

        // Assert
        val taskResult = result.single()

        assertEquals(task.id, taskResult.id)
        assertEquals(task.title, taskResult.title)
        assertEquals(task.description, taskResult.description)
        assertEquals(task.status, taskResult.status)
        assertEquals(task.createdAt, taskResult.createdAt)
    }

    @Test
    fun `should return all tasks when multiple tasks exist`() {
        // Arrange
        val task1 = createTask(title = "Learn Kotlin")
        val task2 = createTask(title = "Learn Spring Boot")
        val task3 = createTask(title = "Learn Hexagonal Architecture")

        val service = createService(task1, task2, task3)
        val query = ListTasksQuery()

        // Act
        val result = service.execute(query)

        // Assert
        assertTaskIds(result, task1, task2, task3)
    }

    @Test
    fun `should return pending and completed tasks when no status filter is provided`() {
        // Arrange
        val pendingTask = createTask(
            title = "Learn Kotlin",
        )

        val completedTask = createTask(
            title = "Learn Spring Boot",
        )

        completedTask.complete()

        val service = createService(pendingTask, completedTask)
        val query = ListTasksQuery()

        // Act
        val result = service.execute(query)

        // Assert
        assertTaskIds(result, pendingTask, completedTask)

        val pendingResult = result.single {
            it.id == pendingTask.id
        }

        val completedResult = result.single {
            it.id == completedTask.id
        }

        assertEquals(TaskStatus.PENDING, pendingResult.status)
        assertEquals(TaskStatus.COMPLETED, completedResult.status)
    }

    @Test
    fun `should return different tasks even when they have the same title`() {
        // Arrange
        val title = "Study Kotlin"

        val task1 = createTask(title = title)
        val task2 = createTask(title = title)

        val service = createService(task1, task2)
        val query = ListTasksQuery()

        // Act
        val result = service.execute(query)

        // Assert
        assertTaskIds(result, task1, task2)
        assertTrue(result.all { it.title == title })
    }

    @Test
    fun `should propagate the exception when the repository fails`() {
        // Arrange
        val failure = IllegalStateException(
            "Database unavailable",
        )

        val repository = FailingTaskRepository(failure)
        val service = ListTasksService(repository, fixtureUser)
        val query = ListTasksQuery()

        // Act
        val exception = assertThrows<IllegalStateException> {
            service.execute(query)
        }

        // Assert
        assertSame(failure, exception)
    }

    private fun createService(
        vararg tasks: Task,
    ): ListTasksService {
        val repository = TaskRepositoryStub(*tasks)

        return ListTasksService(repository, fixtureUser)
    }

    private fun assertTaskIds(
        result: List<TaskResult>,
        vararg expectedTasks: Task,
    ) {
        assertEquals(expectedTasks.size, result.size)

        val expectedIds = expectedTasks.map { it.id }.toSet()
        val actualIds = result.map { it.id }.toSet()

        assertEquals(expectedIds, actualIds)
    }
}