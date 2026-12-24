package com.danidev.taskflow.task.application.organization.collaboration

import com.danidev.taskflow.shared.domain.normalizedEmail
import com.danidev.taskflow.task.application.organization.OrganizationConflict
import com.danidev.taskflow.task.application.organization.OrganizationMissing
import com.danidev.taskflow.task.application.organization.OrganizationSession
import com.danidev.taskflow.task.application.organization.requireChange
import com.danidev.taskflow.task.domain.InvalidOrganizationValue
import com.danidev.taskflow.task.domain.ProjectRole
import java.util.UUID

class Collaboration(
    private val session: OrganizationSession,
    private val access: CollaborationRepository,
) {
    fun members(project: UUID) = access.members(session.actor, project).ifEmpty { throw OrganizationMissing() }

    fun grant(project: UUID, member: UUID, role: ProjectRole) = session.write { owner ->
        requireChange(access.changeRole(owner, project, member, role.assignable()))
    }

    fun remove(project: UUID, member: UUID) = session.write { actor ->
        requireChange(access.remove(actor, project, member))
    }

    fun sent(project: UUID) = access.sent(session.actor, project) ?: throw OrganizationMissing()

    fun received() = access.received(session.actor)

    fun invite(project: UUID, address: String, role: ProjectRole) = session.write { owner ->
        requireActive(access.lockOwned(owner, project))
        val email = normalizedEmail(address) ?: throw InvalidOrganizationValue("Correo inválido.")
        if (access.includes(project, email)) {
            throw OrganizationConflict("Esta persona ya pertenece al proyecto.")
        }
        access.invite(project, email, role.assignable())
    }

    fun accept(invitation: UUID) = session.write { actor ->
        requireActive(access.lockForAcceptance(actor, invitation))
        requireChange(access.accept(actor, invitation))
    }

    fun withdraw(invitation: UUID) = session.write { actor ->
        requireChange(access.withdraw(actor, invitation))
    }

    private fun requireActive(destination: Destination?) {
        if (destination == null) throw OrganizationMissing()
        if (destination.archived) throw OrganizationConflict("El proyecto está archivado.")
    }
}
