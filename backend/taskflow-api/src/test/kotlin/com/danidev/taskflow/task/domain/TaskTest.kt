package com.danidev.taskflow.task.domain

import com.danidev.taskflow.task.domain.exception.BlankTaskTitleException
import com.danidev.taskflow.task.domain.exception.TaskAlreadyCompletedException
import com.danidev.taskflow.task.domain.exception.TaskTitleTooLongException
import com.danidev.taskflow.task.fixture.createTask
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource
import org.junit.jupiter.api.Assertions.assertNotSame
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import java.util.UUID

/**
 * - Arrange -- Preparar: Preparamos los datos y objetos necesarios
 * - Act -- Actuar: Ejecutamos la operación que queremos comprobar
 * - Assert -- Verificar: Comprobamos que el resultado obtenido coincide con el esperado
 */
class TaskTest {

    @Test
    fun `should consider tasks equal when they have the same id`() {
        // Arrange
        val id = UUID.randomUUID()

        val task1 = createTask(
            id = id,
            title = "Learn Kotlin",
        )

        val task2 = createTask(
            id = id,
            title = "Learn Hexagonal Architecture",
        )

        // Assert
        assertNotSame(task1, task2)
        assertEquals(task1, task2)
    }

    @Test
    fun `should consider tasks different when they have different ids`() {
        // Arrange
        val task1 = createTask(
            id = UUID.randomUUID(),
            title = "Learn Kotlin",
        )

        val task2 = createTask(
            id = UUID.randomUUID(),
            title = "Learn Kotlin",
        )

        // Assert
        assertNotEquals(task1, task2)
    }

    @Test
    fun `should have the same hash code when tasks have the same id`() {
        // Arrange
        val id = UUID.randomUUID()

        val task1 = createTask(
            id = id,
            title = "Learn Kotlin",
        )

        val task2 = createTask(
            id = id,
            title = "Learn Hexagonal Architecture",
        )

        // Assert
        assertEquals(task1.hashCode(), task2.hashCode())
    }

    @Test
    fun `should preserve hash code when task properties change`() {
        // Arrange
        val task = createTask()
        val originalHashCode = task.hashCode()

        // Act
        task.rename("Updated title")
        task.changeDescription("Updated description")
        task.complete()

        // Assert
        assertEquals(originalHashCode, task.hashCode())
    }

    @Test
    fun `should create task with pending status`() {
        // Act
        val task = createTask()

        // Assert
        assertEquals(TaskStatus.PENDING, task.status)
    }

    @ParameterizedTest
    @ValueSource(strings = ["", " ", "     ", "\t", "\n", "\r", " \t\n "])
    fun `should throw exception when title is blank`(title: String) {
        // Act & Assert
        assertThrows<BlankTaskTitleException> {
            createTask(title = title)
        }
    }

    @ParameterizedTest
    @ValueSource(ints = [1, 2, 149, 150])
    fun `should create task when title length is valid`(length: Int) {
        // Arrange
        val title = "A".repeat(length)

        // Act
        val task = createTask(title = title)

        // Assert
        assertEquals(title, task.title)
    }

    @ParameterizedTest
    @ValueSource(ints = [151, 152, 200, 1000])
    fun `should throw exception when title exceeds maximum length`(
        length: Int,
    ) {
        // Arrange
        val title = "A".repeat(length)

        // Act
        val exception = assertThrows<TaskTitleTooLongException> {
            createTask(title = title)
        }

        // Assert
        assertEquals(150, exception.maxLength)
    }

    @Test
    fun `should rename task when new title is valid`() {
        // Arrange
        val task = createTask()
        val newTitle = "Learn Hexagonal Architecture"

        // Act
        task.rename(newTitle)

        // Assert
        assertEquals(newTitle, task.title)
    }

    @ParameterizedTest
    @ValueSource(strings = ["", " ", "     ", "\t", "\n"])
    fun `should reject blank title when renaming task`(
        newTitle: String,
    ) {
        // Arrange
        val task = createTask()

        // Act & Assert
        assertThrows<BlankTaskTitleException> {
            task.rename(newTitle)
        }
    }

    @Test
    fun `should preserve original title when rename fails`() {
        // Arrange
        val originalTitle = "Learn Kotlin"
        val task = createTask(title = originalTitle)
        val invalidTitle = "A".repeat(151)

        // Act
        val exception = assertThrows<TaskTitleTooLongException> {
            task.rename(invalidTitle)
        }

        // Assert
        assertEquals(150, exception.maxLength)
        assertEquals(originalTitle, task.title)
    }

    @Test
    fun `should create task without description`() {
        // Act
        val task = createTask(description = null)

        // Assert
        assertNull(task.description)
    }

    @Test
    fun `should change task description`() {
        // Arrange
        val task = createTask(description = "Original description")

        val newDescription = "Study domain-driven design"

        // Act
        task.changeDescription(newDescription)

        // Assert
        assertEquals(newDescription, task.description)
    }

    @Test
    fun `should remove task description`() {
        // Arrange
        val task = createTask(description = "Original description")

        // Act
        task.changeDescription(null)

        // Assert
        assertNull(task.description)
    }

    @Test
    fun `should complete pending task`() {
        // Arrange
        val task = createTask()

        // Act
        task.complete()

        // Assert
        assertEquals(TaskStatus.COMPLETED, task.status)
    }

    @Test
    fun `should throw exception when task is already completed`() {
        // Arrange
        val task = createTask()
        task.complete()

        // Act
        val exception = assertThrows<TaskAlreadyCompletedException> {
            task.complete()
        }

        // Assert
        assertEquals(task.id, exception.taskId)
        assertEquals(TaskStatus.COMPLETED, task.status)
    }

    @Test
    fun `should prevent duplicate tasks with the same id in a hash set`() {
        // Arrange
        val id = UUID.randomUUID()

        val task1 = createTask(
            id = id,
            title = "Learn Kotlin",
        )

        val task2 = createTask(
            id = id,
            title = "Learn Spring Boot",
        )

        val tasks = hashSetOf(task1)

        // Act
        val added = tasks.add(task2)

        // Assert
        assertFalse(added)
        assertEquals(1, tasks.size)
        assertTrue(tasks.contains(task2))
    }

    @Test
    fun `should find task in hash set after modifying its properties`() {
        // Arrange
        val task = createTask()
        val tasks = hashSetOf(task)

        // Act
        task.rename("Learn Hexagonal Architecture")
        task.changeDescription("Updated description")
        task.complete()

        // Assert
        assertTrue(tasks.contains(task))
        assertEquals(1, tasks.size)
    }
}
