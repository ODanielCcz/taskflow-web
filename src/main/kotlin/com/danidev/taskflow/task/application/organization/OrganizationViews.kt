package com.danidev.taskflow.task.application.organization

import com.danidev.taskflow.task.domain.ProjectRole
import java.time.Instant
import java.util.UUID

data class ProjectSummary(
    val id: UUID,
    val ownerId: UUID,
    val ownerName: String,
    val name: String,
    val color: String,
    val icon: String,
    val archived: Boolean,
    val role: ProjectRole,
    val total: Long,
    val completed: Long,
)

data class Member(val id: UUID, val name: String, val role: ProjectRole)

data class SentInvitation(val id: UUID, val email: String, val role: ProjectRole, val expiresAt: Instant)

data class ReceivedInvitation(
    val id: UUID,
    val projectId: UUID,
    val projectName: String,
    val ownerName: String,
    val role: ProjectRole,
    val expiresAt: Instant,
)

data class TagView(val id: UUID, val ownerId: UUID, val name: String, val color: String)

data class ActivityEntry(
    val id: Long,
    val projectId: UUID?,
    val taskId: UUID?,
    val actorId: UUID?,
    val actorName: String,
    val event: String,
    val title: String,
    val detail: String?,
    val occurredAt: Instant,
)

data class ActivityPage(val items: List<ActivityEntry>, val hasMore: Boolean)
