package com.danidev.taskflow.task.application.organization.activity

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.query.InvalidPageException
import org.junit.jupiter.api.Test
import java.time.Instant
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ActivityHistoryTest {
    private val actor = UUID.randomUUID()
    private val project = UUID.randomUUID()
    private val task = UUID.randomUUID()

    private fun entry(id: Long) = ActivityEntry(
        id, project, task, actor, "Ana", "TASK_CREATED", "Revisar", null, Instant.EPOCH,
    )

    @Test
    fun `passes both filters and the current identity and requests one extra entry`() {
        val calls = mutableListOf<ActivityWindow>()
        val history = ActivityHistory(CurrentUser { actor }) { user, projectId, taskId, window ->
            assertEquals(actor, user)
            assertEquals(project, projectId)
            assertEquals(task, taskId)
            calls.add(window)
            listOf(entry(9), entry(8), entry(7))
        }
        val page = history.page(project, task, 3, 2)
        assertEquals(listOf(ActivityWindow(6, 3, null)), calls)
        assertEquals(listOf(9L, 8L), page.items.map { it.id })
        assertTrue(page.hasMore)
        assertEquals("8", page.nextBeforeId)
    }

    @Test
    fun `cursor keeps all digits and starts after the last visible row without an offset`() {
        val history = ActivityHistory(CurrentUser { actor }) { _, _, _, window ->
            when (window) {
                ActivityWindow(0, 2, null) -> listOf(entry(Long.MAX_VALUE), entry(1))
                ActivityWindow(0, 2, Long.MAX_VALUE) -> listOf(entry(1))
                else -> error("Unexpected position")
            }
        }
        val cursor = history.page(null, null, 0, 1).nextBeforeId
        assertEquals(Long.MAX_VALUE.toString(), cursor)
        assertEquals(ActivityPage(listOf(entry(1)), false), history.page(null, null, 0, 1, cursor?.toLong()))
    }

    @Test
    fun `an exact last page stays complete and each query resolves the current identity`() {
        var current = actor
        val history = ActivityHistory(CurrentUser { current }) { viewer, _, _, _ ->
            if (viewer == actor) listOf(entry(1)) else emptyList()
        }
        val page = history.page(null, null, 0, 1)
        assertEquals(listOf(entry(1)), page.items)
        assertFalse(page.hasMore)
        current = UUID.randomUUID()
        assertEquals(ActivityPage(emptyList(), false), history.page(null, null, 0, 1))
    }

    @Test
    fun `rejects invalid pagination and overflowing offsets before reading`() {
        val history = ActivityHistory(CurrentUser { actor }) { _, _, _, _ -> error("Unexpected query") }
        assertFailsWith<InvalidPageException> { history.page(project, null, 0, 20, 0) }
        assertFailsWith<InvalidPageException> { history.page(project, null, 1, 20, 1) }
        for ((page, size) in listOf(-1 to 30, 0 to 0, 0 to 101, Int.MAX_VALUE to 100)) {
            assertFailsWith<InvalidPageException> { history.page(project, null, page, size) }
        }
    }
}
