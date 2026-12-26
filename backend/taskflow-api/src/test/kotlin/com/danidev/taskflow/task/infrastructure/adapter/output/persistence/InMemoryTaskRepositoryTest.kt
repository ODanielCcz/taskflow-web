package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.domain.Plan
import com.danidev.taskflow.task.domain.Recurrence
import com.danidev.taskflow.task.domain.TaskStatus
import com.danidev.taskflow.task.fixture.createTask
import com.danidev.taskflow.task.fixture.fixtureOwner
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import java.time.Instant
import java.time.LocalDate
import java.util.UUID
import kotlin.test.assertNotNull

class InMemoryTaskRepositoryTest {

    private lateinit var repository: InMemoryTaskRepository

    @Test
    fun `a stored February occurrence keeps its monthly anchor and revision when reloaded`() {
        val january = createTask()
        january.changePlan(Plan(dueDate = LocalDate.parse("2028-01-31"), recurrence = Recurrence.MONTHLY))
        january.complete()
        val february = requireNotNull(january.nextOccurrence(Instant.EPOCH))
        repository.save(february)
        repository.update(february.id, fixtureOwner) { it.rename("Leap day") }
        val restored = assertNotNull(repository.findById(february.id, fixtureOwner))
        restored.complete()
        assertEquals(LocalDate.parse("2028-03-31"), restored.nextOccurrence(Instant.EPOCH)?.plan?.dueDate)
        assertEquals(2L, restored.version)
    }

    @BeforeEach
    fun setUp() {
        repository = InMemoryTaskRepository()
    }

    @Test
    fun `should save and retrieve a task by id`() {
        val task = createTask(title = "Learn Kotlin", description = "Study collections")

        repository.save(task)

        val saved = assertNotNull(repository.findById(task.id, fixtureOwner))
        assertEquals(task.id, saved.id)
        assertEquals("Learn Kotlin", saved.title)
        assertEquals("Study collections", saved.description)
        assertEquals(task.createdAt, saved.createdAt)
        assertEquals(TaskStatus.PENDING, saved.status)
    }

    @Test
    fun `should return null when task does not exist`() {
        repository.save(createTask())

        assertNull(repository.findById(UUID.randomUUID(), fixtureOwner))
    }

    @Test
    fun `should store tasks with different ids independently`() {
        val first = createTask(title = "Learn Kotlin")
        val second = createTask(title = "Learn Spring Boot")

        repository.save(first)
        repository.save(second)

        val savedFirst = assertNotNull(repository.findById(first.id, fixtureOwner))
        val savedSecond = assertNotNull(repository.findById(second.id, fixtureOwner))
        assertEquals(first.id, savedFirst.id)
        assertEquals(first.title, savedFirst.title)
        assertEquals(second.id, savedSecond.id)
        assertEquals(second.title, savedSecond.title)
    }

    @Test
    fun `should update existing task when saving the same id`() {
        val original = createTask(title = "Original title")
        repository.save(original)
        val updated = createTask(id = original.id, title = "Updated title", description = null)

        repository.save(updated)

        val saved = assertNotNull(repository.findById(original.id, fixtureOwner))
        assertEquals(original.id, saved.id)
        assertEquals("Updated title", saved.title)
        assertNull(saved.description)
    }

    @Test
    fun `should preserve completed status when saving task`() {
        val task = createTask()
        task.complete()

        repository.save(task)

        val saved = assertNotNull(repository.findById(task.id, fixtureOwner))
        assertEquals(TaskStatus.COMPLETED, saved.status)
    }

    @Test
    fun `should preserve stored task when original task changes without saving`() {
        val task = createTask(title = "Original title")
        repository.save(task)

        task.rename("Modified title")

        val stored = assertNotNull(repository.findById(task.id, fixtureOwner))
        assertEquals("Original title", stored.title)
    }

    @Test
    fun `should preserve stored task when retrieved task changes without saving`() {
        val task = createTask(title = "Original title")
        repository.save(task)
        val retrieved = assertNotNull(repository.findById(task.id, fixtureOwner))

        retrieved.rename("Modified title")

        val stored = assertNotNull(repository.findById(task.id, fixtureOwner))
        assertEquals("Original title", stored.title)
    }

    @Test
    fun `different owners cannot see overwrite or delete each other's tasks`() {
        val task = createTask()
        val other = UUID.randomUUID()
        repository.save(task)
        assertNull(repository.findById(task.id, other))
        assertEquals(emptyList<UUID>(), repository.findAll(other).map { it.id })
        assertEquals(false, repository.deleteById(task.id, other))
        kotlin.test.assertFailsWith<IllegalArgumentException> {
            repository.save(createTask(id = task.id, ownerId = other))
        }
        assertEquals(fixtureOwner, repository.findById(task.id, fixtureOwner)?.ownerId)
    }
}
