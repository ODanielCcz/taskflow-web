package com.danidev.taskflow.integration

import com.danidev.taskflow.task.api.event.*
import com.danidev.taskflow.task.application.command.CompleteTaskCommand
import com.danidev.taskflow.task.application.port.output.TaskEventPublisher
import com.danidev.taskflow.task.application.port.output.TaskTransitions
import com.danidev.taskflow.task.application.service.CompleteTaskService
import java.util.UUID
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.TimeUnit
import org.awaitility.Awaitility.await
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Primary
import org.springframework.dao.DuplicateKeyException
import org.springframework.jdbc.core.JdbcTemplate

@SpringBootTest(properties = [
    "spring.datasource.url=jdbc:tc:taskflowpg:17-bookworm:///task_events",
    "taskflow.events.enabled=true", "taskflow.events.delay=75",
])
class TaskEventFlowTest {
    @TestConfiguration(proxyBeanMethods = false)
    class Transport {
        @Bean @Primary
        fun messages() = Confirmed()
    }

    class Confirmed : TaskEventPublisher {
        val messages = ConcurrentLinkedQueue<TaskMessage>()
        override fun publish(message: TaskMessage) { messages.add(message) }
    }

    @Autowired private lateinit var confirmed: Confirmed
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
    fun `the scheduled relay confirms committed changes in causal order`() {
        fun published() = db.queryForObject(
            "SELECT count(*) FROM task_event_outbox WHERE task_id=? AND published_at IS NOT NULL",
            Int::class.java, task,
        )
        await().atMost(6, TimeUnit.SECONDS).untilAsserted { assertEquals(1, published()) }
        assertTrue(confirmed.messages.single { it.event.taskId == task }.event is ReminderScheduled)
        complete()
        await().atMost(6, TimeUnit.SECONDS).untilAsserted { assertEquals(3, published()) }
        val events = confirmed.messages.filter { it.event.taskId == task }
        assertEquals(3, events.size)
        assertTrue(events.zipWithNext().all { (first, second) -> first.sequence < second.sequence })
        assertEquals(ReminderCancelled(task, reminder), events[1].event)
        assertEquals(TaskCompleted(task), events[2].event)
        assertEquals(1, db.queryForObject("SELECT count(*) FROM tasks WHERE occurrence_of=?", Int::class.java, task))
        assertEquals(1, db.queryForObject(
            "SELECT count(*) FROM project_activity WHERE task_id=? AND event='TASK_COMPLETED'", Int::class.java, task,
        ))
    }
}
