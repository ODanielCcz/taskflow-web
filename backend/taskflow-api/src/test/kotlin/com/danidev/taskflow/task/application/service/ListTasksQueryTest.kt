package com.danidev.taskflow.task.application.service

import com.danidev.taskflow.task.application.double.TaskRepositoryStub
import com.danidev.taskflow.task.application.query.ListTasksQuery
import com.danidev.taskflow.task.domain.TaskStatus
import com.danidev.taskflow.task.fixture.createTask
import com.danidev.taskflow.task.fixture.fixtureUser
import java.time.Instant
import java.util.UUID
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class ListTasksQueryTest {
    private val pending = createTask()
    private val completed = createTask().apply { complete() }
    private val service = ListTasksService(TaskRepositoryStub(pending, completed), fixtureUser)

    @Test
    fun `filters by pending status`() {
        val result = service.execute(ListTasksQuery(TaskStatus.PENDING))
        assertEquals(listOf(pending.id), result.map { it.id })
    }

    @Test
    fun `filters by completed status`() {
        val result = service.execute(ListTasksQuery(TaskStatus.COMPLETED))
        assertEquals(listOf(completed.id), result.map { it.id })
    }

    @Test
    fun `returns an empty list when no task matches`() {
        val onlyPending = ListTasksService(TaskRepositoryStub(pending), fixtureUser)
        assertEquals(0, onlyPending.execute(ListTasksQuery(TaskStatus.COMPLETED)).size)
    }

    @Test
    fun `orders newest first and breaks ties by ascending UUID`() {
        val old = createTask(id = UUID(0, 1), createdAt = Instant.EPOCH)
        val first = createTask(id = UUID(0, 2), createdAt = Instant.ofEpochSecond(1))
        val second = createTask(id = UUID(0, 3), createdAt = first.createdAt)
        val reader = TaskRepositoryStub(old, second, first)
        val result = ListTasksService(reader, fixtureUser).execute(ListTasksQuery())
        assertEquals(listOf(first.id, second.id, old.id), result.map { it.id })
    }
}
