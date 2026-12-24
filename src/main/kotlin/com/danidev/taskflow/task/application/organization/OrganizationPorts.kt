package com.danidev.taskflow.task.application.organization

import com.danidev.taskflow.task.domain.ProjectFields
import com.danidev.taskflow.task.domain.ProjectRole
import com.danidev.taskflow.task.domain.TagFields
import java.util.UUID

interface OrganizationTransaction {
    fun <T : Any> run(actor: UUID, work: () -> T): T
}

interface ProjectRepository {
    fun list(actor: UUID): List<ProjectSummary>
    fun create(owner: UUID, fields: ProjectFields): UUID
    fun update(owner: UUID, project: UUID, fields: ProjectFields, archived: Boolean): Boolean
}

interface CollaborationRepository {
    fun members(actor: UUID, project: UUID): List<Member>
    fun changeRole(owner: UUID, project: UUID, user: UUID, role: ProjectRole): Boolean
    fun remove(actor: UUID, project: UUID, user: UUID): Boolean
    /** A missing or inaccessible project returns null. An empty list means there are no pending invitations. */
    fun sent(owner: UUID, project: UUID): List<SentInvitation>?
    fun received(actor: UUID): List<ReceivedInvitation>
    fun lockOwned(owner: UUID, project: UUID): Destination?
    fun includes(project: UUID, email: String): Boolean
    fun invite(project: UUID, email: String, role: ProjectRole): UUID
    fun lockForAcceptance(actor: UUID, invitation: UUID): Destination?
    fun accept(actor: UUID, invitation: UUID): Boolean
    fun withdraw(actor: UUID, invitation: UUID): Boolean
}

data class Destination(val archived: Boolean)

interface TagRepository {
    fun list(actor: UUID): List<TagView>
    fun create(owner: UUID, fields: TagFields): UUID
    fun update(owner: UUID, tag: UUID, fields: TagFields): Boolean
}

interface ActivityReader {
    fun entries(actor: UUID, project: UUID?, task: UUID?, offset: Long, limit: Int): List<ActivityEntry>
}
