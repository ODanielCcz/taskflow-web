package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.TaskPermissions
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.domain.ProjectRole
import com.danidev.taskflow.task.domain.TaskStatus
import com.danidev.taskflow.transport.telemetry.Telemetry
import java.util.UUID
import org.springframework.jdbc.core.JdbcTemplate

// Bind the authenticated UUID twice. Page reads use the same two paths in DashboardSql.
internal const val VISIBLE = "(owner_id=? OR project_id IN (SELECT project_id FROM project_members WHERE user_id=?))"

internal const val ACCESS_ROLE = """CASE WHEN t.owner_id=? THEN 'OWNER' ELSE (
    SELECT m.role FROM project_members m WHERE m.project_id=t.project_id AND m.user_id=?
) END AS access_role"""

internal fun JdbcTemplate.recordActor(actor: UUID) {
    query(
        "SELECT set_config('taskflow.actor', ?, true), set_config('taskflow.traceparent', ?, true)",
        { _, _ -> Unit }, actor.toString(), Telemetry.currentParent().orEmpty(),
    )
}

internal fun JdbcTemplate.projectOwner(project: UUID, actor: UUID, moving: Boolean = false): UUID {
    val (owner, archived) = query(
        "SELECT owner_id, archived FROM projects WHERE id=? FOR SHARE",
        { row, _ -> row.getObject("owner_id", UUID::class.java) to row.getBoolean("archived") }, project,
    ).singleOrNull() ?: throw TaskNotFoundException(project)
    val role = lockedRole(actor, owner, project, project)
    TaskPermissions.requireDestination(role, archived, moving)
    return owner
}

/** Lock the membership until commit so removal or a change of role cannot race a write. */
internal fun JdbcTemplate.lockedRole(actor: UUID, owner: UUID, project: UUID?, task: UUID): ProjectRole {
    if (owner == actor) return ProjectRole.OWNER
    return query(
        "SELECT role FROM project_members WHERE project_id=? AND user_id=? FOR SHARE",
        { row, _ -> ProjectRole.valueOf(row.getString("role")) }, project, actor,
    ).singleOrNull() ?: throw TaskNotFoundException(task)
}

internal fun JdbcTemplate.lockVisibleTask(actor: UUID, id: UUID, trash: Boolean = false, write: Boolean = true): TaskStatus {
    val state = if (trash) "deleted_at IS NOT NULL" else "deleted_at IS NULL"
    val row = query(
        "SELECT owner_id,project_id,status FROM tasks WHERE id=? AND $state AND $VISIBLE FOR UPDATE",
        { r, _ -> Triple(r.getObject("owner_id", UUID::class.java), r.getObject("project_id", UUID::class.java), r.getString("status")) },
        id, actor, actor,
    ).singleOrNull() ?: throw TaskNotFoundException(id)
    val role = lockedRole(actor, row.first, row.second, id)
    if (write) TaskPermissions.requireEdit(role)
    recordActor(actor)
    return TaskStatus.valueOf(row.third)
}
