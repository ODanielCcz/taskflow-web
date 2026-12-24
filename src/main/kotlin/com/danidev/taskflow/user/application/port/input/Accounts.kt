package com.danidev.taskflow.user.application.port.input

import com.danidev.taskflow.user.application.result.AccountSettings
import com.danidev.taskflow.user.application.result.AuditEvent
import com.danidev.taskflow.user.application.result.SessionInfo
import java.util.UUID

interface Accounts {
    fun settings(): AccountSettings
    fun sessions(): List<SessionInfo>
    fun revoke(session: UUID?)
    fun change(current: String, replacement: String)
    fun delete(current: String)
    fun request(email: String)
    fun verification()
    fun reset(code: String, replacement: String)
    fun verify(code: String)
    fun audit(): List<AuditEvent>
}
