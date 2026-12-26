package com.danidev.taskflow.shared.application

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import java.util.UUID

class OutboxBackoffTest {
    @Test
    fun `different leases spread retries within the budget even after many failures`() {
        val tokens = listOf(UUID(0, 0), UUID(0, 500), UUID(0, Int.MIN_VALUE.toLong()))
        for ((attempt, ceiling) in listOf(1 to 5, 2 to 30, 3 to 120, 4 to 600, Int.MAX_VALUE to 600)) {
            val times = tokens.map { OutboxBackoff.delay(attempt, it).toMillis() }
            assertTrue(times.all { it in (ceiling * 900L)..(ceiling * 1_000L) })
            assertTrue(times.distinct().size > 1)
        }
        assertThrows(IllegalArgumentException::class.java) { OutboxBackoff.delay(0, tokens.first()) }
    }
}
