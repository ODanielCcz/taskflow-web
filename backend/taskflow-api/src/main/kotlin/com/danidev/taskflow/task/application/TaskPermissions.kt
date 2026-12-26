package com.danidev.taskflow.task.application

import com.danidev.taskflow.task.application.exception.ProjectClosed
import com.danidev.taskflow.task.application.exception.TaskAccessDenied
import com.danidev.taskflow.task.application.exception.TaskChangedException
import com.danidev.taskflow.task.domain.ProjectRole
import com.danidev.taskflow.task.domain.TaskStatus

data class TaskCapabilities(val edit: Boolean, val reassign: Boolean)

data class MemberCapabilities(val manage: Boolean, val leave: Boolean)

data class ProjectCapabilities(
    val createTask: Boolean,
    val editTasks: Boolean,
    val receiveTask: Boolean,
    val reassignTasks: Boolean,
    val manageProject: Boolean,
    val manageMembers: Boolean,
    val invite: Boolean,
)

/** The caller establishes visibility first. Archiving only blocks new assignments and invitations. */
object TaskPermissions {
    fun task(role: ProjectRole) = when (role) {
        ProjectRole.OWNER -> TaskCapabilities(edit = true, reassign = true)
        ProjectRole.EDITOR -> TaskCapabilities(edit = true, reassign = false)
        ProjectRole.VIEWER -> TaskCapabilities(edit = false, reassign = false)
    }

    fun member(isOwner: Boolean, target: ProjectRole, self: Boolean): MemberCapabilities {
        val collaborator = target != ProjectRole.OWNER
        return MemberCapabilities(manage = isOwner && collaborator, leave = self && collaborator)
    }

    fun project(role: ProjectRole, archived: Boolean): ProjectCapabilities {
        val rights = task(role)
        val owner = role == ProjectRole.OWNER
        return ProjectCapabilities(
            createTask = rights.edit && !archived,
            editTasks = rights.edit,
            receiveTask = rights.reassign && !archived,
            reassignTasks = rights.reassign,
            manageProject = owner,
            manageMembers = owner,
            invite = owner && !archived,
        )
    }

    fun requireEdit(role: ProjectRole) {
        if (!task(role).edit) throw TaskAccessDenied()
    }

    fun requireDestination(role: ProjectRole, archived: Boolean, moving: Boolean) {
        val rights = project(role, archived)
        if (!rights.editTasks) throw TaskAccessDenied()
        if (!rights.createTask) throw ProjectClosed()
        if (moving && !rights.receiveTask) throw TaskAccessDenied()
    }

    fun requireReassignment(role: ProjectRole) {
        if (!task(role).reassign) throw TaskAccessDenied()
    }

    fun requireReminder(status: TaskStatus) {
        if (status != TaskStatus.PENDING) throw TaskChangedException()
    }
}
