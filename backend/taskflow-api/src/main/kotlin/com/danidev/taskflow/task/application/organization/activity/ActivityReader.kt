package com.danidev.taskflow.task.application.organization.activity

import java.time.Instant
import java.util.UUID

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

fun interface ActivityReader {
    fun entries(actor: UUID, project: UUID?, task: UUID?, offset: Long, limit: Int): List<ActivityEntry>
}
