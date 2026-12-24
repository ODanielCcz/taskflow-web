package com.danidev.taskflow.user.application.result

import java.time.Instant
import java.util.UUID

data class AccountSettings(val email: String, val verified: Boolean, val role: String)
data class SessionInfo(val id: UUID, val expiresAt: Instant)
data class AuditEvent(val actor: UUID?, val event: String, val occurredAt: Instant)
