package com.danidev.taskflow.task.application.organization.collaboration

import com.danidev.taskflow.task.application.MemberCapabilities
import com.danidev.taskflow.task.domain.ProjectRole
import java.time.Instant
import java.util.UUID

data class Member(val id: UUID, val name: String, val role: ProjectRole, val capabilities: MemberCapabilities)

data class SentInvitation(val id: UUID, val email: String, val role: ProjectRole, val expiresAt: Instant)

data class ReceivedInvitation(
    val id: UUID,
    val projectId: UUID,
    val projectName: String,
    val ownerName: String,
    val role: ProjectRole,
    val expiresAt: Instant,
)
