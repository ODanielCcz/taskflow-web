package com.danidev.taskflow.user

import com.danidev.taskflow.user.domain.*
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import java.time.Instant
import java.util.UUID

class UserIdentityTest {
    private fun user(id: UUID, name: String = "Ana") =
        User(id, name, Email("ana@example.org"), "fixture", Instant.EPOCH)

    @Test
    fun `two instances with the same ID represent the same user`() {
        val id = UUID.randomUUID()
        val first = user(id)
        val second = user(id, "Laura")
        assertEquals(first, second)
        assertEquals(first.hashCode(), second.hashCode())
    }

    @Test
    fun `different IDs remain distinct despite matching attributes`() {
        assertNotEquals(user(UUID.randomUUID()), user(UUID.randomUUID()))
    }

    @Test
    fun `renaming keeps membership in a hash set`() {
        val id = UUID.randomUUID()
        val original = user(id)
        val users = hashSetOf(original)
        original.rename("Laura")
        assertTrue(users.contains(user(id, "Laura")))
        assertFalse(users.add(user(id)))
    }
}
