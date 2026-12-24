package com.danidev.taskflow.user.application.port.output

import com.danidev.taskflow.user.application.result.AccountSettings
import com.danidev.taskflow.user.application.result.AuditEvent
import com.danidev.taskflow.user.application.result.SessionInfo
import java.util.UUID

enum class Purpose { RESET, VERIFY }

fun interface AccountMail {
    fun send(email: String, purpose: Purpose, code: String)
}

fun interface AccountTransaction {
    fun run(action: () -> Unit)
}

class LockedAccount(val email: String, val passwordHash: String)

interface AccountRepository {
    fun settings(id: UUID): AccountSettings?
    fun sessions(id: UUID): List<SessionInfo>
    fun lock(id: UUID): LockedAccount?
    fun lockByEmail(email: String): UUID?
    fun revoke(id: UUID, session: UUID?)
    fun replacePassword(id: UUID, hash: String)
    fun delete(id: UUID)
    fun issue(id: UUID, purpose: Purpose): String
    fun consume(code: String, purpose: Purpose): UUID?
    fun markVerified(id: UUID)
    fun audit(): List<AuditEvent>
}
