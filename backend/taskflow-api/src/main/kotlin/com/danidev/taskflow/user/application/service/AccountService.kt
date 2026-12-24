package com.danidev.taskflow.user.application.service

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.user.application.exception.EditDenied
import com.danidev.taskflow.user.application.exception.InvalidAccountCode
import com.danidev.taskflow.user.application.exception.UserMissing
import com.danidev.taskflow.user.application.port.input.Accounts
import com.danidev.taskflow.user.application.port.output.*
import com.danidev.taskflow.user.application.result.AuditEvent
import com.danidev.taskflow.user.domain.Email
import com.danidev.taskflow.user.domain.InvalidUser
import com.danidev.taskflow.user.domain.User
import java.util.UUID

class AccountService(
    private val actor: CurrentUser,
    private val accounts: AccountRepository,
    private val passwords: PasswordHasher,
    private val mail: AccountMail,
    private val transaction: AccountTransaction,
) : Accounts {
    override fun settings() = accounts.settings(actor.id()) ?: throw UserMissing()
    override fun sessions() = accounts.sessions(actor.id())

    override fun revoke(session: UUID?) = transaction.run {
        val id = actor.id()
        accounts.lock(id) ?: throw EditDenied()
        accounts.revoke(id, session)
    }

    private fun confirm(current: String): UUID {
        val id = actor.id()
        val account = accounts.lock(id) ?: throw EditDenied()
        passwords.confirm(current, account.passwordHash)
        return id
    }

    private fun replace(id: UUID, replacement: String) {
        User.validatePassword(replacement)
        accounts.replacePassword(id, passwords.hash(replacement))
        accounts.revoke(id, null)
    }

    override fun change(current: String, replacement: String) = transaction.run {
        replace(confirm(current), replacement)
    }

    override fun delete(current: String) = transaction.run {
        accounts.delete(confirm(current))
    }

    override fun request(email: String) {
        val address = try {
            Email(email).value
        } catch (_: InvalidUser) {
            return
        }
        transaction.run {
            val id = accounts.lockByEmail(address) ?: return@run
            issue(id, address, Purpose.RESET)
        }
    }

    override fun verification() = transaction.run {
        val id = actor.id()
        val account = accounts.lock(id) ?: throw EditDenied()
        issue(id, account.email, Purpose.VERIFY)
    }

    private fun issue(id: UUID, address: String, purpose: Purpose) {
        val code = accounts.issue(id, purpose)
        mail.send(address, purpose, code)
    }

    override fun reset(code: String, replacement: String) = transaction.run {
        val id = accounts.consume(code, Purpose.RESET) ?: throw InvalidAccountCode()
        replace(id, replacement)
    }

    override fun verify(code: String) = transaction.run {
        val id = accounts.consume(code, Purpose.VERIFY) ?: throw InvalidAccountCode()
        accounts.markVerified(id)
    }

    override fun audit(): List<AuditEvent> {
        if (settings().role != "ADMIN") throw EditDenied()
        return accounts.audit()
    }
}

internal fun PasswordHasher.confirm(current: String, storedHash: String) {
    if (current.length > 256 || !matches(current, storedHash)) throw EditDenied()
}
