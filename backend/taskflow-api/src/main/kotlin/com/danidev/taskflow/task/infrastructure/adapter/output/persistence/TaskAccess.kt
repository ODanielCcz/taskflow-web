package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.transport.telemetry.Telemetry
import com.danidev.taskflow.task.application.exception.ProjectClosed
import com.danidev.taskflow.task.application.exception.TaskAccessDenied
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import org.springframework.jdbc.core.JdbcTemplate
import java.util.UUID

// Both predicates bind the authenticated UUID twice. Apply them before LIMIT or aggregation.
internal const val VISIBLE = "(owner_id=? OR project_id IN (SELECT project_id FROM project_members WHERE user_id=?))"
internal const val EDITABLE = "(owner_id=? OR project_id IN (SELECT project_id FROM project_members WHERE user_id=? AND role='EDITOR'))"

internal fun JdbcTemplate.recordActor(actor: UUID) {
    query(
        "SELECT set_config('taskflow.actor', ?, true), set_config('taskflow.traceparent', ?, true)",
        { _, _ -> Unit }, actor.toString(), Telemetry.currentParent().orEmpty(),
    )
}

internal fun JdbcTemplate.projectOwner(project: UUID, actor: UUID): UUID {
    val (owner, archived) = query(
        "SELECT owner_id, archived FROM projects WHERE id=? FOR SHARE",
        { row, _ -> row.getObject("owner_id", UUID::class.java) to row.getBoolean("archived") }, project,
    ).singleOrNull() ?: throw TaskNotFoundException(project)
    checkMembership(actor, owner, project, project)
    if (archived) throw ProjectClosed()
    return owner
}

/** Lock the membership until commit so removal or a change of role cannot race a write. */
internal fun JdbcTemplate.checkMembership(actor: UUID, owner: UUID, project: UUID?, task: UUID, write: Boolean = true) {
    if (owner == actor) return
    val role = query(
        "SELECT role FROM project_members WHERE project_id=? AND user_id=? FOR SHARE",
        { row, _ -> row.getString("role") }, project, actor,
    ).singleOrNull() ?: throw TaskNotFoundException(task)
    if (write && role != "EDITOR") throw TaskAccessDenied()
}

internal fun JdbcTemplate.lockVisibleTask(actor: UUID, id: UUID, trash: Boolean = false, write: Boolean = true): String {
    val state = if (trash) "deleted_at IS NOT NULL" else "deleted_at IS NULL"
    val row = query(
        "SELECT owner_id,project_id,status FROM tasks WHERE id=? AND $state AND $VISIBLE FOR UPDATE",
        { r, _ -> Triple(r.getObject("owner_id", UUID::class.java), r.getObject("project_id", UUID::class.java), r.getString("status")) },
        id, actor, actor,
    ).singleOrNull() ?: throw TaskNotFoundException(id)
    checkMembership(actor, row.first, row.second, id, write)
    recordActor(actor)
    return row.third
}
