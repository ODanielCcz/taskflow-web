package com.danidev.taskflow.task.application.organization

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.query.validatePage
import com.danidev.taskflow.task.domain.ProjectFields
import com.danidev.taskflow.task.domain.TagFields
import java.util.UUID

class OrganizationMissing : RuntimeException("El elemento no está disponible para esta cuenta.")
class OrganizationConflict(message: String, cause: Throwable? = null) : RuntimeException(message, cause)

internal fun requireChange(changed: Boolean) {
    if (!changed) throw OrganizationMissing()
}

class OrganizationSession(
    private val current: CurrentUser,
    private val transaction: OrganizationTransaction,
) {
    val actor: UUID get() = current.id()

    fun <T : Any> write(operation: (UUID) -> T): T {
        val id = actor
        return transaction.run(id) { operation(id) }
    }
}

class Organization(
    private val session: OrganizationSession,
    private val projects: ProjectRepository,
    private val tags: TagRepository,
    private val activity: ActivityReader,
) {
    fun projects() = projects.list(session.actor)

    fun createProject(fields: ProjectFields) = session.write { owner ->
        projects.create(owner, fields.normalized())
    }

    fun updateProject(project: UUID, fields: ProjectFields, archived: Boolean) = session.write { owner ->
        requireChange(projects.update(owner, project, fields.normalized(), archived))
    }

    fun tags() = tags.list(session.actor)

    fun createTag(fields: TagFields) = session.write { owner ->
        tags.create(owner, fields.normalized())
    }

    fun updateTag(tag: UUID, fields: TagFields) = session.write { owner ->
        requireChange(tags.update(owner, tag, fields.normalized()))
    }

    fun activity(project: UUID?, task: UUID?, page: Int, size: Int): ActivityPage {
        validatePage(page, size)
        val entries = activity.entries(session.actor, project, task, page.toLong() * size, size + 1)
        return ActivityPage(entries.take(size), entries.size > size)
    }
}
