package com.danidev.taskflow.user.infrastructure.adapter.output.persistence

import com.danidev.taskflow.user.api.NotificationRecipient
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
class JdbcNotificationRecipient(private val db: JdbcTemplate) : NotificationRecipient {
    override fun emailFor(userId: UUID): String? = db.query(
        """SELECT u.email
           FROM users u
           JOIN user_preferences p ON p.user_id=u.id
           WHERE u.id=? AND u.status='ACTIVE' AND u.verified AND p.email_notifications""",
        { row, _ -> row.getString("email") }, userId,
    ).singleOrNull()
}
