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

data class ActivityPage(
    val items: List<ActivityEntry>,
    val hasMore: Boolean,
    // Keep the full bigint value when a browser sends it back.
    val nextBeforeId: String? = null,
)

data class ActivityWindow(val offset: Long, val limit: Int, val beforeId: Long?)

fun interface ActivityReader {
    fun entries(actor: UUID, project: UUID?, task: UUID?, window: ActivityWindow): List<ActivityEntry>
}
