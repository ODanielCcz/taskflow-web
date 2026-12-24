package com.danidev.taskflow.user.infrastructure.adapter.output.persistence

import com.danidev.taskflow.user.application.port.output.ActiveUserLookup
import com.danidev.taskflow.user.application.port.output.LoginCredentials
import com.danidev.taskflow.user.application.port.output.LoginLookup
import com.danidev.taskflow.user.application.port.output.UserRepository
import com.danidev.taskflow.user.domain.Email
import com.danidev.taskflow.user.domain.User
import com.danidev.taskflow.user.domain.UserStatus
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import java.sql.Timestamp
import java.util.UUID

@Repository
class JdbcUserRepository(private val db: JdbcTemplate) : UserRepository, ActiveUserLookup, LoginLookup {
    override fun version(id: UUID): Long? = db.query(
        "SELECT credential_version FROM users WHERE id=? AND status='ACTIVE'",
        { row, _ -> row.getLong("credential_version") }, id,
    ).singleOrNull()

    override fun credentials(email: String): LoginCredentials? = db.query(
        "SELECT id, credential_version, password_hash FROM users WHERE email=? AND status='ACTIVE'",
        { row, _ ->
            LoginCredentials(
                id = row.getObject("id", UUID::class.java),
                version = row.getLong("credential_version"),
                passwordHash = row.getString("password_hash"),
            )
        }, email,
    ).singleOrNull()

    override fun insert(user: User): Boolean = db.update(
        """INSERT INTO users (id, name, email, password_hash, created_at, status)
           VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING""",
        user.id, user.name, user.email.value, user.passwordHash, Timestamp.from(user.createdAt), user.status.name,
    ) == 1

    override fun get(id: UUID): User? = db.query(
        "SELECT id, name, email, password_hash, created_at, status FROM users WHERE id=?",
        { row, _ ->
            User(
                id = row.getObject("id", UUID::class.java),
                name = row.getString("name"),
                email = Email(row.getString("email")),
                passwordHash = row.getString("password_hash"),
                createdAt = row.getTimestamp("created_at").toInstant(),
                status = UserStatus.valueOf(row.getString("status")),
            )
        }, id,
    ).singleOrNull()

    override fun updateName(user: User): Boolean = db.update(
        "UPDATE users SET name=? WHERE id=? AND password_hash=? AND status='ACTIVE'",
        user.name, user.id, user.passwordHash,
    ) == 1
}
