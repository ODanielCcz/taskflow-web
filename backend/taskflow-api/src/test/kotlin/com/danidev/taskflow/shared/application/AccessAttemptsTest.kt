package com.danidev.taskflow.shared.application

import com.danidev.taskflow.shared.application.port.output.AttemptStore
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.util.UUID

class AccessAttemptsTest {
    private val events = mutableListOf<Pair<UUID?, AccessEvent>>()
    private val attempts = AccessAttempts(object : AttemptStore {
        private val counters = mutableMapOf<String, Int>()
        override fun attempts(key: String) = counters.merge(key, 1, Int::plus)!!
        override fun audit(actor: UUID?, event: AccessEvent) {
            events.add(actor to event)
        }
    }, authLimit = 2)

    @Test
    fun `address and password confirmation use independent counters`() {
        val user = UUID.randomUUID()
        repeat(2) { assertTrue(attempts.allowAuthentication("key")) }
        assertFalse(attempts.allowAuthentication("key"))
        assertTrue(attempts.allowAuthentication("other"))
        repeat(10) { assertTrue(attempts.allowConfirmation(user)) }
        assertFalse(attempts.allowConfirmation(user))
        assertTrue(attempts.allowConfirmation(UUID.randomUUID()))
        assertEquals(listOf(user to AccessEvent.CONFIRM_THROTTLED), events)
    }

    @Test
    fun `audit records a denied login without a known user and preserves known actors`() {
        val user = UUID.randomUUID()
        assertEquals(AccessEvent.LOGIN_DENIED, attempts.recordLogin(null, false))
        assertEquals(AccessEvent.LOGIN_OK, attempts.recordLogin(user, true))
        attempts.confirmationDenied(user)
        assertEquals(listOf(
            null to AccessEvent.LOGIN_DENIED, user to AccessEvent.LOGIN_OK, user to AccessEvent.CONFIRM_DENIED,
        ), events)
    }
}
