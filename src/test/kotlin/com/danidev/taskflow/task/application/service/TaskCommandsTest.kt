package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.task.application.command.*
import com.danidev.taskflow.task.application.double.FailingTaskRepository
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.port.output.TaskRepository
import com.danidev.taskflow.task.domain.Task
import com.danidev.taskflow.task.domain.TaskStatus
import com.danidev.taskflow.task.domain.exception.BlankTaskTitleException
import com.danidev.taskflow.task.domain.exception.TaskAlreadyCompletedException
import com.danidev.taskflow.task.fixture.createTask
import com.danidev.taskflow.task.fixture.fixtureUser
import java.util.UUID
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

class TaskCommandsTest {
    private val work = createTask()
    private val repository = RecordingRepository(work)

    @Test
    fun `RenameTask reports the missing ID`() {
        val missing = UUID.randomUUID()
        val error = assertThrows<TaskNotFoundException> {
            RenameTaskService(repository, fixtureUser).execute(RenameTaskCommand(missing, "Updated"))
        }
        assertEquals(missing, error.taskId)
        assertTrue(repository.saved.isEmpty())
    }

    @Test
    fun `RenameTask propagates repository failures`() {
        val failure = IllegalStateException("Unavailable")
        val service = RenameTaskService(FailingTaskRepository(failure), fixtureUser)
        assertSame(failure, assertThrows<IllegalStateException> {
            service.execute(RenameTaskCommand(work.id, "Updated"))
        })
    }

    @Test
    fun `CompleteTask reports the missing ID`() {
        val missing = UUID.randomUUID()
        val error = assertThrows<TaskNotFoundException> {
            CompleteTaskService(repository, fixtureUser).execute(CompleteTaskCommand(missing))
        }
        assertEquals(missing, error.taskId)
        assertTrue(repository.saved.isEmpty())
    }

    @Test
    fun `CompleteTask propagates repository failures`() {
        val failure = IllegalStateException("Unavailable")
        val service = CompleteTaskService(FailingTaskRepository(failure), fixtureUser)
        assertSame(failure, assertThrows<IllegalStateException> {
            service.execute(CompleteTaskCommand(work.id))
        })
    }

    @Test
    fun `ChangeTaskDescription reports the missing ID`() {
        val missing = UUID.randomUUID()
        val error = assertThrows<TaskNotFoundException> {
            ChangeTaskDescriptionService(repository, fixtureUser).execute(ChangeTaskDescriptionCommand(missing, "Updated"))
        }
        assertEquals(missing, error.taskId)
        assertTrue(repository.saved.isEmpty())
    }

    @Test
    fun `ChangeTaskDescription propagates repository failures`() {
        val failure = IllegalStateException("Unavailable")
        val service = ChangeTaskDescriptionService(FailingTaskRepository(failure), fixtureUser)
        assertSame(failure, assertThrows<IllegalStateException> {
            service.execute(ChangeTaskDescriptionCommand(work.id, "Updated"))
        })
    }

    @Test
    fun `DeleteTask reports the missing ID`() {
        val missing = UUID.randomUUID()
        val error = assertThrows<TaskNotFoundException> {
            DeleteTaskService(repository, fixtureUser).execute(DeleteTaskCommand(missing))
        }
        assertEquals(missing, error.taskId)
        assertTrue(repository.saved.isEmpty())
    }

    @Test
    fun `DeleteTask propagates repository failures`() {
        val failure = IllegalStateException("Unavailable")
        val service = DeleteTaskService(FailingTaskRepository(failure), fixtureUser)
        assertSame(failure, assertThrows<IllegalStateException> {
            service.execute(DeleteTaskCommand(work.id))
        })
    }

    @Test
    fun `rename saves the updated title`() {
        RenameTaskService(repository, fixtureUser).execute(RenameTaskCommand(work.id, "Updated"))
        assertEquals("Updated", repository.saved.single().title)
    }

    @Test
    fun `blank title prevents saving`() {
        assertThrows<BlankTaskTitleException> {
            RenameTaskService(repository, fixtureUser).execute(RenameTaskCommand(work.id, " "))
        }
        assertTrue(repository.saved.isEmpty())
    }

    @Test
    fun `completion saves the new status`() {
        CompleteTaskService(repository, fixtureUser).execute(CompleteTaskCommand(work.id))
        assertEquals(TaskStatus.COMPLETED, repository.saved.single().status)
    }

    @Test
    fun `repeated completion prevents saving`() {
        work.complete()
        assertThrows<TaskAlreadyCompletedException> {
            CompleteTaskService(repository, fixtureUser).execute(CompleteTaskCommand(work.id))
        }
        assertTrue(repository.saved.isEmpty())
    }

    @Test
    fun `null clears the description`() {
        ChangeTaskDescriptionService(repository, fixtureUser).execute(ChangeTaskDescriptionCommand(work.id, null))
        assertNull(repository.saved.single().description)
    }

    @Test
    fun `deletion targets the requested task`() {
        DeleteTaskService(repository, fixtureUser).execute(DeleteTaskCommand(work.id))
        assertEquals(work.id, repository.deleted)
        assertTrue(repository.saved.isEmpty())
    }

    private class RecordingRepository(private val task: Task) : TaskRepository {
        val saved = mutableListOf<Task>()
        var deleted: UUID? = null

        override fun save(task: Task) {
            saved.add(task)
        }

        override fun findById(id: UUID, ownerId: UUID) = task.takeIf { it.ownerId == ownerId && it.id == id && deleted == null }

        override fun findAll(ownerId: UUID) = listOfNotNull(findById(task.id, ownerId))

        override fun deleteById(id: UUID, ownerId: UUID): Boolean {
            if (findById(id, ownerId) == null) return false
            deleted = id
            return true
        }
    }
}
