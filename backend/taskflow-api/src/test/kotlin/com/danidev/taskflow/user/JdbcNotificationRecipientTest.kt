package com.danidev.taskflow.user

import com.danidev.taskflow.user.api.NotificationRecipient
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.transaction.annotation.Transactional
import java.util.UUID

@SpringBootTest
@Transactional
class JdbcNotificationRecipientTest {
    @Autowired private lateinit var db: JdbcTemplate
    @Autowired private lateinit var recipient: NotificationRecipient
    private val user = UUID.randomUUID()
    private val email = "$user@example.org"

    @BeforeEach
    fun createRecipient() {
        optIn(user)
    }

    private fun optIn(id: UUID) {
        db.update(
            """INSERT INTO users(id, name, email, password_hash, status, verified, created_at)
               VALUES (?, 'Ana', ?, 'unused', 'ACTIVE', true, now())""", id, "$id@example.org",
        )
        db.update("INSERT INTO user_preferences(user_id, email_notifications) VALUES (?, true)", id)
    }

    @Test
    fun `only the requested account can supply its current email`() {
        assertNull(recipient.emailFor(UUID.randomUUID()))
        assertEquals(email, recipient.emailFor(user))
        db.update("UPDATE users SET email=? WHERE id=?", "new-$email", user)
        assertEquals("new-$email", recipient.emailFor(user))
    }

    @Test
    fun `withdrawn consent and missing preferences both prevent email`() {
        optIn(UUID.randomUUID())
        assertEquals(email, recipient.emailFor(user))
        db.update("UPDATE user_preferences SET email_notifications=false WHERE user_id=?", user)
        assertNull(recipient.emailFor(user))
        db.update("DELETE FROM user_preferences WHERE user_id=?", user)
        assertNull(recipient.emailFor(user))
    }

    @Test
    fun `an unverified address is never returned even with consent`() {
        db.update("UPDATE users SET verified=false WHERE id=?", user)
        assertNull(recipient.emailFor(user))
    }

    @Test
    fun `a disabled account is excluded even with a verified address and consent`() {
        db.update("UPDATE users SET status='DISABLED' WHERE id=?", user)
        assertNull(recipient.emailFor(user))
    }
}
