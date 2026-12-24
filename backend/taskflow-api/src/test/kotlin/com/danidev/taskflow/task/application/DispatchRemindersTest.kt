package com.danidev.taskflow.task.application

import com.danidev.taskflow.task.application.port.output.ReminderQueue
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.util.UUID

class DispatchRemindersTest {
    private val pending = List(51) { UUID.randomUUID() }
    private val delivered = mutableListOf<UUID>()
    private val dispatch = DispatchReminders(object : ReminderQueue {
        private val queue = ArrayDeque(pending)
        override fun claim() = queue.removeFirstOrNull()
        override fun deliver(id: UUID) {
            delivered.add(id)
        }
    })

    @Test
    fun `each batch stops at fifty and the next run drains only remaining reminders`() {
        dispatch.execute()
        assertEquals(pending.take(50), delivered)
        dispatch.execute()
        assertEquals(pending, delivered)
        dispatch.execute()
        assertEquals(pending, delivered)
    }
}
