package com.danidev.taskflow.task.application.organization.projects

import com.danidev.taskflow.task.application.TaskPermissions
import com.danidev.taskflow.task.domain.ProjectFields
import com.danidev.taskflow.task.domain.ProjectRole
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
) {
    val capabilities = TaskPermissions.project(role, archived)
}

interface ProjectRepository {
    fun list(actor: UUID): List<ProjectSummary>
    fun create(owner: UUID, fields: ProjectFields): UUID
    fun update(owner: UUID, project: UUID, fields: ProjectFields, archived: Boolean): Boolean
}
