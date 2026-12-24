package com.danidev.taskflow.integration

import com.danidev.taskflow.task.application.command.CompleteTaskCommand
import com.danidev.taskflow.task.application.port.output.TaskTransitions
import com.danidev.taskflow.task.application.service.CompleteTaskService
import org.awaitility.Awaitility.await
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.dao.DuplicateKeyException
import org.springframework.jdbc.core.JdbcTemplate
import java.util.UUID
import java.util.concurrent.TimeUnit

@SpringBootTest(properties = [
    "spring.datasource.url=jdbc:tc:taskflowpg:17-bookworm:///task_events",
    "taskflow.events.delay=75",
])
class TaskEventFlowTest {
    @Autowired private lateinit var db: JdbcTemplate
    @Autowired private lateinit var transitions: TaskTransitions
    private val task = UUID.randomUUID()
    private val owner = UUID.randomUUID()
    private val reminder = UUID.randomUUID()

    @BeforeEach
    fun prepare() {
        db.update(
            """INSERT INTO users(id,name,email,password_hash,status,created_at)
               VALUES (?,'Ana',?,'unused','ACTIVE',now())""", owner, "$owner@example.org",
        )
        db.update(
            """INSERT INTO tasks(id,owner_id,title,status,created_at,due_date,recurrence)
               VALUES (?,?,'Riego','PENDING',now(),current_date+1,'DAILY')""", task, owner,
        )
        db.update(
            """INSERT INTO task_reminders(id,task_id,user_id,remind_at,time_zone)
               VALUES (?,?,?,now()+interval '1 hour','UTC')""", reminder, task, owner,
        )
    }

    private fun complete() = CompleteTaskService(transitions, { owner }).execute(CompleteTaskCommand(task))

    @Test
    fun `an outbox failure rolls back the completion successor activity and reminder cancellation`() {
        db.update("INSERT INTO task_event_outbox(kind,task_id) VALUES ('TASK_COMPLETED',?)", task)
        assertThrows<DuplicateKeyException> { complete() }
        assertEquals("PENDING", db.queryForObject("SELECT status FROM tasks WHERE id=?", String::class.java, task))
        assertEquals(reminder, db.queryForObject("SELECT id FROM task_reminders WHERE task_id=?", UUID::class.java, task))
        for (sql in listOf(
            "SELECT count(*) FROM tasks WHERE occurrence_of=?",
            "SELECT count(*) FROM project_activity WHERE task_id=? AND event='TASK_COMPLETED'",
            "SELECT count(*) FROM task_event_outbox WHERE task_id=? AND kind='REMINDER_CANCELLED'",
        )) assertEquals(0, db.queryForObject(sql, Int::class.java, task))
    }

    @Test
    fun `committed events schedule and then cancel the personal delivery without sending mail`() {
        fun published() = db.queryForObject(
            "SELECT count(*) FROM task_event_outbox WHERE task_id=? AND published_at IS NOT NULL",
            Int::class.java, task,
        )
        fun state() = db.queryForObject(
            "SELECT state FROM notification_delivery WHERE reminder_id=?", String::class.java, reminder,
        )
        await().atMost(6, TimeUnit.SECONDS).untilAsserted { assertEquals(1, published()) }
        assertEquals("PENDING", state())
        complete()
        await().atMost(6, TimeUnit.SECONDS).untilAsserted { assertEquals(3, published()) }
        assertEquals("CANCELLED", state())
        assertEquals(1, db.queryForObject("SELECT count(*) FROM tasks WHERE occurrence_of=?", Int::class.java, task))
        assertEquals(1, db.queryForObject(
            "SELECT count(*) FROM project_activity WHERE task_id=? AND event='TASK_COMPLETED'", Int::class.java, task,
        ))
    }
}
