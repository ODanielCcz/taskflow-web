package com.danidev.taskflow.task.integration

import com.danidev.taskflow.task.application.command.*
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.query.ListTasksQuery
import com.danidev.taskflow.task.application.service.*
import com.danidev.taskflow.task.domain.TaskStatus
import com.danidev.taskflow.task.fixture.createTask
import com.danidev.taskflow.task.fixture.fixtureOwner
import com.danidev.taskflow.task.fixture.fixtureUser
import com.danidev.taskflow.task.infrastructure.adapter.output.persistence.InMemoryTaskRepository
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

class TaskManagementIntegrationTest {
    private val repository = InMemoryTaskRepository()

    @Test
    fun `changes survive reconstruction and filtering`() {
        val task = createTask()
        repository.save(task)
        repository.save(createTask())
        RenameTaskService(repository, fixtureUser).execute(RenameTaskCommand(task.id, "New title"))
        val descriptions = ChangeTaskDescriptionService(repository, fixtureUser)
        descriptions.execute(ChangeTaskDescriptionCommand(task.id, "New description"))
        CompleteTaskService(repository, fixtureUser).execute(CompleteTaskCommand(task.id))

        val result = ListTasksService(repository, fixtureUser).execute(ListTasksQuery(TaskStatus.COMPLETED)).single()
        assertEquals(task.id, result.id)
        assertEquals("New title", result.title)
        assertEquals("New description", result.description)
        assertEquals(task.createdAt, result.createdAt)
        descriptions.execute(ChangeTaskDescriptionCommand(task.id, null))
        assertNull(repository.findAll(fixtureOwner).single { it.id == task.id }.description)
    }

    @Test
    fun `deletion leaves other tasks intact and fails on repetition`() {
        val first = createTask()
        val second = createTask()
        repository.save(first)
        repository.save(second)
        val service = DeleteTaskService(repository, fixtureUser)
        service.execute(DeleteTaskCommand(first.id))
        assertNull(repository.findById(first.id, fixtureOwner))
        assertEquals(second.id, repository.findAll(fixtureOwner).single().id)
        assertThrows<TaskNotFoundException> { service.execute(DeleteTaskCommand(first.id)) }
    }

    @Test
    fun `findAll isolates unsaved changes`() {
        repository.save(createTask())
        repository.findAll(fixtureOwner).single().complete()
        assertEquals(TaskStatus.PENDING, repository.findAll(fixtureOwner).single().status)
    }
}
