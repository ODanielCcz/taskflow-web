package com.danidev.taskflow.auth.infrastructure.adapter.output.persistence

import com.danidev.taskflow.auth.application.InvalidCredentials
import com.danidev.taskflow.auth.application.TokenPair
import com.danidev.taskflow.auth.application.VerifiedAccount
import com.danidev.taskflow.auth.application.port.output.Sessions
import com.danidev.taskflow.auth.application.port.output.TokenGenerator
import com.danidev.taskflow.shared.application.port.output.ExpiredRecords
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.*

@Component
@Transactional
class JdbcSessions(
    private val db: JdbcTemplate,
    private val jwt: TokenGenerator
) : Sessions, ExpiredRecords {
    override fun purgeExpired() {
        db.update("DELETE FROM refresh_sessions WHERE expires_at <= now()")
    }

    private val random = SecureRandom()

    private fun hash(raw: String) =
        MessageDigest.getInstance("SHA-256")
            .digest(raw.toByteArray())

    override fun open(
        account: VerifiedAccount
    ): TokenPair {
        val user = account.id
        val verified = db.queryForList(
            "SELECT id FROM users WHERE id=? AND status='ACTIVE' AND credential_version=? FOR UPDATE",
            user, account.version
        )
        if (verified.isEmpty()) throw InvalidCredentials()
        return issue(
            UUID.randomUUID(),
            user,
            true
        )
    }

    private fun issue(
        id: UUID,
        user: UUID,
        fresh: Boolean
    ): TokenPair {

        val raw = Base64.getUrlEncoder()
            .withoutPadding()
            .encodeToString(
                ByteArray(32).also(random::nextBytes)
            )

        val digest = hash(raw)

        if (fresh) {

            db.update(
                """
                INSERT INTO refresh_sessions
                VALUES (
                    ?,
                    ?,
                    ?,
                    now() + interval '7 days'
                )
                """,
                id,
                user,
                digest
            )

        } else {

            db.update(
                """
                UPDATE refresh_sessions
                SET current_hash = ?
                WHERE id = ?
                """,
                digest,
                id
            )
        }

        db.update(
            """
            INSERT INTO refresh_history
            VALUES (?, ?)
            """,
            digest,
            id
        )

        val access = jwt.generate(user)

        return TokenPair(
            access.accessToken,
            access.tokenType,
            access.expiresIn,
            raw
        )
    }

    override fun rotate(
        raw: String
    ): TokenPair? {

        val digest = hash(raw)

        val row = db.queryForList(
            """
            SELECT
                s.id,
                s.user_id,
                s.current_hash
            FROM refresh_sessions s
            JOIN refresh_history h
                ON h.session_id = s.id
            JOIN users u
                ON u.id = s.user_id
            WHERE h.token_hash = ?
              AND s.expires_at > clock_timestamp()
              AND u.status = 'ACTIVE'
            FOR UPDATE OF s
            """,
            digest
        ).singleOrNull() ?: return null

        val id = row["id"] as UUID

        if (
            !(row["current_hash"] as ByteArray)
                .contentEquals(digest)
        ) {

            db.update("INSERT INTO security_audit(actor,event) VALUES (?,?)", row["user_id"], "REFRESH_REUSE")
            db.update(
                """
                DELETE FROM refresh_sessions
                WHERE id = ?
                """,
                id
            )

            return null
        }

        return issue(
            id,
            row["user_id"] as UUID,
            false
        )
    }

    override fun close(
        raw: String
    ) {

        db.update(
            """
            DELETE FROM refresh_sessions
            WHERE id IN (
                SELECT session_id
                FROM refresh_history
                WHERE token_hash = ?
            )
            """,
            hash(raw)
        )
    }
}
