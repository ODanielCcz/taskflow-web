package com.danidev.taskflow.task.integration

import com.danidev.taskflow.task.api.ReminderLookup
import com.danidev.taskflow.task.api.ReminderTarget
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.transaction.annotation.Transactional
import java.util.UUID

@SpringBootTest
@Transactional
class JdbcReminderLookupTest {
    @Autowired private lateinit var db: JdbcTemplate
    @Autowired private lateinit var lookup: ReminderLookup
    private val owner = UUID.randomUUID()
    private val task = UUID.randomUUID()
    private val reminder = UUID.randomUUID()

    @BeforeEach
    fun createTask() {
        account(owner)
        db.update(
            """INSERT INTO tasks(id, owner_id, title, status, created_at)
               VALUES (?, ?, 'Riego', 'PENDING', now())""", task, owner,
        )
    }

    @Test
    fun `owner sees the latest title only for the current reminder id`() {
        remind(owner)
        assertEquals(ReminderTarget(owner, "Riego", due = true), lookup.current(reminder))
        db.update("UPDATE tasks SET title='Jardín' WHERE id=?", task)
        assertEquals(ReminderTarget(owner, "Jardín", due = true), lookup.current(reminder))

        val replacement = UUID.randomUUID()
        db.update("UPDATE task_reminders SET id=? WHERE id=?", replacement, reminder)
        assertNull(lookup.current(reminder))
        assertEquals(ReminderTarget(owner, "Jardín", due = true), lookup.current(replacement))
    }

    @Test
    fun `delivery requires membership of this user in this project`() {
        val viewer = UUID.randomUUID()
        val other = UUID.randomUUID()
        account(viewer)
        account(other)
        val projectId = project("Huerto")
        val unrelated = project("Casa")
        db.update("UPDATE tasks SET project_id=? WHERE id=?", projectId, task)
        db.update(
            """INSERT INTO project_members(project_id, user_id, role)
               VALUES (?, ?, 'VIEWER'), (?, ?, 'EDITOR')""", projectId, other, unrelated, viewer,
        )
        remind(viewer)
        assertNull(lookup.current(reminder))

        db.update("INSERT INTO project_members(project_id, user_id, role) VALUES (?, ?, 'VIEWER')", projectId, viewer)
        assertEquals(ReminderTarget(viewer, "Riego", due = true), lookup.current(reminder))
        db.update("DELETE FROM project_members WHERE project_id=? AND user_id=?", projectId, viewer)
        assertNull(lookup.current(reminder))
    }

    @Test
    fun `future reminders can wait but expired reminders have no target`() {
        remind(owner)
        db.update("UPDATE task_reminders SET remind_at=clock_timestamp()+interval '1 minute' WHERE id=?", reminder)
        assertEquals(ReminderTarget(owner, "Riego", due = false), lookup.current(reminder))
        db.update("UPDATE task_reminders SET remind_at=clock_timestamp()-interval '14 minutes 30 seconds' WHERE id=?", reminder)
        assertEquals(ReminderTarget(owner, "Riego", due = true), lookup.current(reminder))
        db.update("UPDATE task_reminders SET remind_at=clock_timestamp()-interval '15 minutes 30 seconds' WHERE id=?", reminder)
        assertNull(lookup.current(reminder))
    }

    @Test
    fun `a stale reminder cannot reveal a completed task`() {
        db.update("UPDATE tasks SET status='COMPLETED' WHERE id=?", task)
        remind(owner)
        assertNull(lookup.current(reminder))
    }

    @Test
    fun `a stale reminder cannot reveal a trashed task`() {
        db.update("UPDATE tasks SET deleted_at=now() WHERE id=?", task)
        remind(owner)
        assertNull(lookup.current(reminder))
    }

    private fun account(id: UUID) {
        db.update(
            """INSERT INTO users(id, name, email, password_hash, status, created_at)
               VALUES (?, 'Ana', ?, 'unused', 'ACTIVE', now())""", id, "$id@example.org",
        )
    }

    private fun project(name: String): UUID {
        val id = UUID.randomUUID()
        db.update(
            """INSERT INTO projects(id, owner_id, name, color, icon)
               VALUES (?, ?, ?, '#124Af8', 'book')""", id, owner, name,
        )
        return id
    }

    private fun remind(user: UUID) {
        // The worker cannot see this uncommitted reminder. Its due time is later than transaction start.
        db.update(
            """INSERT INTO task_reminders(id, task_id, user_id, remind_at, time_zone)
               VALUES (?, ?, ?, clock_timestamp(), 'UTC')""", reminder, task, user,
        )
    }
}
