package com.danidev.taskflow.task.application.organization.collaboration

import com.danidev.taskflow.task.domain.ProjectRole
import java.util.UUID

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
