package com.danidev.taskflow.user.application

import java.util.UUID

enum class Purpose { RESET, VERIFY }

fun interface AccountMail {
    fun send(email: String, purpose: Purpose, code: String)
}

interface Accounts {
    fun settings(id: UUID): Map<String, Any?>
    fun sessions(id: UUID): List<Map<String, Any?>>
    fun revoke(id: UUID, session: UUID?)
    fun change(id: UUID, current: String, replacement: String)
    fun delete(id: UUID, current: String)
    fun request(email: String)
    fun verification(id: UUID)
    fun consume(code: String, purpose: Purpose, replacement: String?)
    fun audit(id: UUID): List<Map<String, Any?>>
}
