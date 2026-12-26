package com.danidev.taskflow.task.application

import com.danidev.taskflow.task.application.exception.ProjectClosed
import com.danidev.taskflow.task.application.exception.TaskAccessDenied
import com.danidev.taskflow.task.application.exception.TaskChangedException
import com.danidev.taskflow.task.domain.ProjectRole
import com.danidev.taskflow.task.domain.TaskStatus
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

class TaskPermissionsTest {
    @Test
    fun `archiving blocks destinations but preserves existing tasks and membership management`() {
        for (role in ProjectRole.entries) {
            val open = TaskPermissions.project(role, false)
            val archived = TaskPermissions.project(role, true)
            assertEquals(open.copy(createTask = false, receiveTask = false, invite = false), archived)
            assertEquals(open.editTasks, TaskPermissions.task(role).edit)
            assertEquals(open.reassignTasks, TaskPermissions.task(role).reassign)
        }
        assertThrows<ProjectClosed> { TaskPermissions.requireDestination(ProjectRole.OWNER, true, true) }
        assertThrows<ProjectClosed> { TaskPermissions.requireDestination(ProjectRole.EDITOR, true, false) }
        assertThrows<TaskAccessDenied> { TaskPermissions.requireDestination(ProjectRole.VIEWER, true, false) }
    }

    @Test
    fun `creating as an editor does not transfer ownership or allow moves`() {
        TaskPermissions.requireDestination(ProjectRole.EDITOR, false, false)
        TaskPermissions.requireEdit(ProjectRole.EDITOR)
        assertThrows<TaskAccessDenied> { TaskPermissions.requireReassignment(ProjectRole.EDITOR) }
        assertThrows<TaskAccessDenied> { TaskPermissions.requireDestination(ProjectRole.EDITOR, false, true) }
        assertTrue(TaskPermissions.project(ProjectRole.OWNER, false).receiveTask)
        assertFalse(TaskPermissions.project(ProjectRole.EDITOR, false).manageProject)
        assertThrows<TaskAccessDenied> { TaskPermissions.requireEdit(ProjectRole.VIEWER) }
    }

    @Test
    fun `visible pending tasks accept private reminders regardless of edit access`() {
        TaskPermissions.requireReminder(TaskStatus.PENDING)
        assertThrows<TaskChangedException> { TaskPermissions.requireReminder(TaskStatus.COMPLETED) }
    }
}
