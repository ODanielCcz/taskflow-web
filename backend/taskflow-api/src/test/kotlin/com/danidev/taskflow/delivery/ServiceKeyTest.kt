package com.danidev.taskflow.delivery

import com.danidev.taskflow.delivery.infrastructure.configuration.DeliveryConfiguration
import com.danidev.taskflow.delivery.infrastructure.configuration.ServiceKey
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.mock.env.MockEnvironment
import org.springframework.mock.web.MockHttpServletRequest
import java.util.UUID

class ServiceKeyTest {
    private val active = UUID.randomUUID().toString()
    private val previous = UUID.randomUUID().toString()

    private fun configured(old: String? = null): ServiceKey {
        val environment = MockEnvironment().withProperty("taskflow.service.key", active)
        if (old != null) environment.setProperty("TASKFLOW_PREVIOUS_SERVICE_KEY", old)
        return DeliveryConfiguration().serviceKey(environment)
    }

    @Test
    fun `rotation overlaps both keys for one credential and revokes the previous key when removed`() {
        fun call(method: String, action: String, vararg keys: String) =
            MockHttpServletRequest(method, "/internal/v1/reminders/${UUID.randomUUID()}/$action").apply {
                for (credential in keys) addHeader("X-TaskFlow-Service-Key", credential)
            }
        val rotating = configured(previous)
        val finished = configured()
        for ((method, action) in listOf("POST" to "authorize", "PUT" to "receipt")) {
            assertTrue(rotating.authorizes(call(method, action, active)))
            assertTrue(rotating.authorizes(call(method, action, previous)))
            assertTrue(finished.authorizes(call(method, action, active)))
            assertFalse(finished.authorizes(call(method, action, previous)))
            assertFalse(rotating.authorizes(call(method, action)))
            assertFalse(rotating.authorizes(call(method, action, "")))
            assertFalse(rotating.authorizes(call(method, action, active, previous)))
            assertFalse(rotating.authorizes(call(method, action, previous, previous)))
            assertFalse(rotating.authorizes(call(method, action, "$active,$previous")))
            assertFalse(rotating.authorizes(call(method, action, previous).apply { addHeader("Authorization", "Bearer test") }))
        }
        assertFalse(rotating.authorizes(call("GET", "receipt", previous)))
        assertFalse(rotating.authorizes(call("POST", "other", previous)))
    }

    @Test
    fun `an explicitly configured old key must also be strong and distinct`() {
        for (old in listOf("", " ", "a".repeat(31), "b".repeat(32) + " ", "é".repeat(32), active)) {
            val error = assertThrows<IllegalArgumentException> { configured(old) }
            assertFalse(error.message.orEmpty().contains(active))
            if (old.length >= 31) assertFalse(error.message.orEmpty().contains(old))
        }
    }

    @Test
    fun `rejects short or non printable service keys without displaying their values`() {
        for (secret in listOf("a".repeat(31), "é".repeat(32), "x".repeat(32) + "\r", " ".repeat(32))) {
            val error = assertThrows<IllegalArgumentException> { ServiceKey(secret) }
            assertFalse(error.message.orEmpty().contains(secret))
        }
    }

    @Test
    fun `the whole key is case sensitive and non ASCII cannot be replaced by a question mark`() {
        val prefix = "a".repeat(31)
        val key = ServiceKey(prefix + "?")
        assertTrue(key.matches(prefix + "?"))
        for (invalid in listOf("", prefix, prefix + "?a", prefix.uppercase() + "?", prefix + "é")) {
            assertFalse(key.matches(invalid))
        }
    }
}
