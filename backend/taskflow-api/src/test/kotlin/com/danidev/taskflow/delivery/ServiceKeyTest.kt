package com.danidev.taskflow.delivery

import com.danidev.taskflow.delivery.infrastructure.configuration.ServiceKey
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

class ServiceKeyTest {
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
