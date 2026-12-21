package com.danidev.taskflow.user

import com.danidev.taskflow.user.domain.*
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource
import java.time.Instant
import java.util.UUID

class UserDomainTest {
    @Test
    fun `email has normalized value equality`() {
        val a = Email("  Ana+demo@Example.org ")
        val b = Email("ana+demo@example.org")
        assertEquals("ana+demo@example.org", a.value)
        assertEquals(1, setOf(a, b).size)
    }

    @ParameterizedTest
    @ValueSource(strings = ["", "ana", "a..b@example.org", "a@-example.org", "a@localhost", "a@b..org"])
    fun `rejects malformed email`(value: String) {
        assertThrows<InvalidUser> { Email(value) }
    }

    @Test
    fun `password limits include both boundaries`() {
        User.validatePassword("a".repeat(15))
        User.validatePassword("a".repeat(128))
        for (value in listOf("a".repeat(14), "x".repeat(129), " ".repeat(25)))
            assertThrows<InvalidUser> { User.validatePassword(value) }
    }

    @Test
    fun `invalid rename preserves the original name`() {
        val user = User(UUID.randomUUID(), " Ana ", Email("a@example.org"), "fixture", Instant.EPOCH)
        for (name in listOf("  ", "a".repeat(81))) {
            assertThrows<InvalidUser> { user.rename(name) }
            assertEquals("Ana", user.name)
        }
    }
}
