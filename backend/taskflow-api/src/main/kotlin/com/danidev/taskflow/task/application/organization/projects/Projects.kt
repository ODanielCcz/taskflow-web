package com.danidev.taskflow.task.application.organization.projects

import com.danidev.taskflow.task.application.organization.OrganizationSession
import com.danidev.taskflow.task.application.organization.requireChange
import com.danidev.taskflow.task.domain.ProjectFields
import java.util.UUID

class Projects(
    private val session: OrganizationSession,
    private val projects: ProjectRepository,
) {
    fun list() = projects.list(session.actor)

    fun create(fields: ProjectFields) = session.write { owner ->
        projects.create(owner, fields.normalized())
    }

    fun update(project: UUID, fields: ProjectFields, archived: Boolean) = session.write { owner ->
        requireChange(projects.update(owner, project, fields.normalized(), archived))
    }
}
