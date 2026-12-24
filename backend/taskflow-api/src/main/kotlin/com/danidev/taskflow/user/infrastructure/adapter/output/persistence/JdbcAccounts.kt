package com.danidev.taskflow.user.infrastructure.adapter.output.persistence

import com.danidev.taskflow.shared.application.port.output.ExpiredRecords
import com.danidev.taskflow.user.application.port.output.AccountRepository
import com.danidev.taskflow.user.application.port.output.LockedAccount
import com.danidev.taskflow.user.application.port.output.Purpose
import com.danidev.taskflow.user.application.result.AccountSettings
import com.danidev.taskflow.user.application.result.AuditEvent
import com.danidev.taskflow.user.application.result.SessionInfo
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Component
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import java.util.UUID

@Component
class JdbcAccounts(private val db: JdbcTemplate) : AccountRepository, ExpiredRecords {
    override fun purgeExpired() {
        db.update("DELETE FROM account_codes WHERE expires_at <= now()")
    }

    private val random = SecureRandom()
    private fun digest(raw: String) = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray())

    private fun record(id: UUID, event: String) {
        db.update("INSERT INTO security_audit(actor,event) VALUES (?,?)", id, event)
    }

    override fun settings(id: UUID) = db.query(
        "SELECT email, verified, account_role FROM users WHERE id=? AND status='ACTIVE'",
        { row, _ -> AccountSettings(row.getString("email"), row.getBoolean("verified"), row.getString("account_role")) },
        id,
    ).singleOrNull()

    override fun sessions(id: UUID) = db.query(
        """SELECT id, expires_at FROM refresh_sessions
           WHERE user_id=? AND expires_at>now() ORDER BY expires_at DESC, id""",
        { row, _ -> SessionInfo(row.getObject("id", UUID::class.java), row.getTimestamp("expires_at").toInstant()) },
        id,
    )

    override fun lock(id: UUID) = db.query(
        "SELECT email, password_hash FROM users WHERE id=? AND status='ACTIVE' FOR UPDATE",
        { row, _ -> LockedAccount(row.getString("email"), row.getString("password_hash")) }, id,
    ).singleOrNull()

    override fun lockByEmail(email: String) = db.query(
        "SELECT id FROM users WHERE email=? AND status='ACTIVE' FOR UPDATE",
        { row, _ -> row.getObject("id", UUID::class.java) }, email,
    ).singleOrNull()

    override fun revoke(id: UUID, session: UUID?) {
        if (session == null) {
            db.update("UPDATE users SET credential_version=credential_version+1 WHERE id=?", id)
            db.update("DELETE FROM refresh_sessions WHERE user_id=?", id)
            record(id, "ALL_SESSIONS_REVOKED")
        } else {
            val removed = db.update("DELETE FROM refresh_sessions WHERE id=? AND user_id=?", session, id)
            if (removed == 1) record(id, "SESSION_REVOKED")
        }
    }

    override fun replacePassword(id: UUID, hash: String) {
        db.update("UPDATE users SET password_hash=? WHERE id=?", hash, id)
        db.update("DELETE FROM account_codes WHERE user_id=?", id)
        record(id, "PASSWORD_CHANGED")
    }

    override fun delete(id: UUID) {
        db.update("DELETE FROM tasks WHERE owner_id=?", id)
        db.update("DELETE FROM users WHERE id=?", id)
        record(id, "ACCOUNT_DELETED")
    }

    override fun issue(id: UUID, purpose: Purpose): String {
        val code = Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(32).also(random::nextBytes))
        db.update(
            """INSERT INTO account_codes(user_id,purpose,digest,expires_at)
               VALUES (?,?,?,now()+interval '15 minutes')
               ON CONFLICT(user_id,purpose) DO UPDATE SET digest=excluded.digest, expires_at=excluded.expires_at""",
            id, purpose.name, digest(code),
        )
        record(id, "CODE_" + purpose.name)
        return code
    }

    override fun consume(code: String, purpose: Purpose): UUID? {
        if (code.length != 43) return null
        val hash = digest(code)
        val id = db.query(
            """SELECT u.id FROM users u JOIN account_codes c ON c.user_id=u.id
               WHERE c.digest=? AND c.purpose=? AND u.status='ACTIVE' FOR UPDATE OF u""",
            { row, _ -> row.getObject("id", UUID::class.java) }, hash, purpose.name,
        ).singleOrNull() ?: return null
        val removed = db.update(
            """DELETE FROM account_codes WHERE user_id=? AND digest=? AND purpose=?
               AND expires_at>clock_timestamp()""", id, hash, purpose.name,
        )
        return id.takeIf { removed == 1 }
    }

    override fun markVerified(id: UUID) {
        db.update("UPDATE users SET verified=true WHERE id=?", id)
        record(id, "EMAIL_VERIFIED")
    }

    override fun audit() = db.query(
        "SELECT actor, event, occurred_at FROM security_audit ORDER BY id DESC LIMIT 100",
        { row, _ ->
            AuditEvent(row.getObject("actor", UUID::class.java), row.getString("event"), row.getTimestamp("occurred_at").toInstant())
        },
    )
}
