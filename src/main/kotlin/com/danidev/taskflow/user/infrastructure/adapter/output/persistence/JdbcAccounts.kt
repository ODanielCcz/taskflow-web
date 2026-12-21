package com.danidev.taskflow.user.infrastructure.adapter.output.persistence

import com.danidev.taskflow.user.application.*
import com.danidev.taskflow.user.application.port.output.PasswordHasher
import com.danidev.taskflow.user.domain.*
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import org.springframework.http.HttpStatus.*
import org.springframework.web.server.ResponseStatusException
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.*

@Component
@Transactional
class JdbcAccounts(
    private val db: JdbcTemplate,
    private val passwords: PasswordHasher,
    private val mail: AccountMail,
) : Accounts {
    private val random = SecureRandom()
    private fun digest(raw: String) = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray())

    private fun record(id: UUID?, event: String) {
        db.update("INSERT INTO security_audit(actor,event) VALUES (?,?)", id, event)
    }

    override fun settings(id: UUID) =
        db.queryForMap("SELECT email, verified, account_role AS role FROM users WHERE id=?", id)

    override fun sessions(id: UUID) = db.queryForList(
        """SELECT id, expires_at::text AS "expiresAt" FROM refresh_sessions
           WHERE user_id=? AND expires_at>now() ORDER BY expires_at DESC""", id)

    private fun locked(id: UUID) = db.queryForList(
        "SELECT email,password_hash FROM users WHERE id=? AND status='ACTIVE' FOR UPDATE", id
    ).singleOrNull() ?: throw ResponseStatusException(FORBIDDEN)

    override fun revoke(id: UUID, session: UUID?) {
        locked(id)
        if (session == null) {
            db.update("UPDATE users SET credential_version=credential_version+1 WHERE id=?", id)
            db.update("DELETE FROM refresh_sessions WHERE user_id=?", id)
            record(id, "ALL_SESSIONS_REVOKED")
        } else {
            db.update("DELETE FROM refresh_sessions WHERE id=? AND user_id=?", session, id)
            record(id, "SESSION_REVOKED")
        }
    }

    private fun confirm(id: UUID, current: String) {
        val row = locked(id)
        if (current.length > 256 || !passwords.matches(current, row["password_hash"] as String)) {
            throw ResponseStatusException(FORBIDDEN)
        }
    }

    private fun replace(id: UUID, replacement: String) {
        User.validatePassword(replacement)
        db.update("UPDATE users SET password_hash=? WHERE id=?", passwords.hash(replacement), id)
        db.update("DELETE FROM account_codes WHERE user_id=?", id)
        revoke(id, null)
        record(id, "PASSWORD_CHANGED")
    }

    override fun change(id: UUID, current: String, replacement: String) {
        confirm(id, current)
        replace(id, replacement)
    }

    override fun delete(id: UUID, current: String) {
        confirm(id, current)
        db.update("DELETE FROM tasks WHERE owner_id=?", id)
        db.update("DELETE FROM users WHERE id=?", id)
        record(id, "ACCOUNT_DELETED")
    }

    override fun request(email: String) {
        val address = try { Email(email).value } catch (_: InvalidUser) { return }
        val row = db.queryForList("SELECT id FROM users WHERE email=? AND status='ACTIVE' FOR UPDATE", address)
            .singleOrNull() ?: return
        issue(row["id"] as UUID, address, Purpose.RESET)
    }

    override fun verification(id: UUID) {
        issue(id, locked(id)["email"] as String, Purpose.VERIFY)
    }

    private fun issue(id: UUID, address: String, purpose: Purpose) {
        val code = Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(32).also(random::nextBytes))
        db.update("""INSERT INTO account_codes(user_id,purpose,digest,expires_at)
            VALUES (?,?,?,now()+interval '15 minutes')
            ON CONFLICT(user_id,purpose) DO UPDATE SET digest=excluded.digest, expires_at=excluded.expires_at""",
            id, purpose.name, digest(code))
        record(id, "CODE_" + purpose.name)
        mail.send(address, purpose, code)
    }

    override fun consume(code: String, purpose: Purpose, replacement: String?) {
        val invalid = ResponseStatusException(BAD_REQUEST, "Código inválido o caducado")
        if (code.length != 43) throw invalid
        val hash = digest(code)
        val row = db.queryForList("""SELECT u.id FROM users u JOIN account_codes c ON c.user_id=u.id
            WHERE c.digest=? AND c.purpose=? AND u.status='ACTIVE' FOR UPDATE OF u""",
            hash, purpose.name).singleOrNull() ?: throw invalid
        val id = row["id"] as UUID
        if (db.update("""DELETE FROM account_codes WHERE user_id=? AND digest=? AND purpose=?
                AND expires_at>clock_timestamp()""", id, hash, purpose.name) != 1) throw invalid
        when (purpose) {
            Purpose.RESET -> replace(id, replacement ?: throw invalid)
            Purpose.VERIFY -> {
                db.update("UPDATE users SET verified=true WHERE id=?", id)
                record(id, "EMAIL_VERIFIED")
            }
        }
    }

    override fun audit(id: UUID): List<Map<String, Any?>> {
        if (settings(id)["role"] != "ADMIN") throw ResponseStatusException(FORBIDDEN)
        return db.queryForList("SELECT actor,event,occurred_at::text FROM security_audit ORDER BY id DESC LIMIT 100")
    }
}
