package com.danidev.taskflow.integration

import com.danidev.taskflow.task.infrastructure.adapter.output.persistence.recordActor
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import com.danidev.taskflow.testing.TraceRecorder
import com.danidev.taskflow.transport.telemetry.Telemetry
import io.opentelemetry.api.trace.SpanKind
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.jdbc.core.JdbcTemplate
import org.awaitility.Awaitility.await
import io.micrometer.core.instrument.MeterRegistry
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.AfterEach
import com.danidev.taskflow.shared.application.PurgeExpiredRecords
import com.danidev.taskflow.task.api.event.ReminderScheduled
import com.danidev.taskflow.task.api.event.TaskMessage
import com.danidev.taskflow.task.application.PublicationResult
import com.danidev.taskflow.task.application.PublishTaskEvents
import com.danidev.taskflow.task.application.port.output.Publication
import com.danidev.taskflow.task.application.port.output.TaskOutbox
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import java.util.UUID
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@SpringBootTest(properties = [
    "spring.datasource.url=jdbc:tc:taskflowpg:17-bookworm:///event_store",
    "taskflow.metrics.queue-delay=100",
])
class TaskOutboxTest {
    @Autowired private lateinit var outbox: TaskOutbox
    @Autowired private lateinit var db: JdbcTemplate
    private val task = UUID.randomUUID()
    private val reminder = UUID.randomUUID()

    @Autowired private lateinit var transactions: PlatformTransactionManager

    @Test
    fun `context survives commit without leaking into the next event on the same connection pool`() {
        val legacy = requireNotNull(outbox.claim())
        assertNull(legacy.message.traceParent)
        assertTrue(outbox.acknowledge(legacy))
        TraceRecorder().use { recorder ->
            val expected = recorder.telemetry.span("schedule", SpanKind.SERVER) {
                TransactionTemplate(transactions).executeWithoutResult {
                    db.recordActor(UUID.randomUUID())
                    prepare()
                }
                Telemetry.currentParent()
            }
            assertNotNull(expected)
            val traced = requireNotNull(outbox.claim())
            assertEquals(expected, traced.message.traceParent)
            assertTrue(outbox.acknowledge(traced))
            prepare()
            assertNull(requireNotNull(outbox.claim()).message.traceParent)
        }
    }

    @BeforeEach
    fun prepare() {
        db.update(
            """INSERT INTO task_event_outbox(kind,task_id,reminder_id,due_at)
               VALUES ('REMINDER_SCHEDULED',?,?,now()+interval '1 hour')""", task, reminder,
        )
    }

    @AfterEach
    fun clean() = db.execute("TRUNCATE task_event_outbox")

    @Test
    fun `a delayed confirm is rejected and replay carries the original event identity`() {
        val original = requireNotNull(outbox.claim())
        db.update("UPDATE task_event_outbox SET available_at=now() WHERE event_id=?", original.message.id)
        val replay = requireNotNull(outbox.claim())
        assertEquals(original.message, replay.message)
        assertFalse(outbox.acknowledge(original))
        assertTrue(outbox.acknowledge(replay))
        assertNull(outbox.claim())
    }

    @Test
    fun `a failing event blocks only its task until retry exhaustion and can be replayed`() {
        val results = mutableListOf<PublicationResult>()
        val other = UUID.randomUUID()
        val flaky = PublishTaskEvents(outbox) { message ->
            if (message.event is ReminderScheduled) error("Projection unavailable")
        }
        db.update(
            "INSERT INTO task_event_outbox(kind,task_id,reminder_id) VALUES ('REMINDER_CANCELLED',?,?)", task, reminder,
        )
        db.update("INSERT INTO task_event_outbox(kind,task_id) VALUES ('TASK_COMPLETED',?)", other)
        flaky.execute { results.add(it) }
        assertEquals(listOf(PublicationResult.RETRY, PublicationResult.PUBLISHED), results)
        assertEquals(true, db.queryForObject(
            "SELECT published_at IS NOT NULL FROM task_event_outbox WHERE task_id=?", Boolean::class.java, other,
        ))
        repeat(4) {
            db.update("UPDATE task_event_outbox SET available_at=now() WHERE kind='REMINDER_SCHEDULED'")
            flaky.execute { result -> results.add(result) }
        }
        assertEquals(4, results.count { it == PublicationResult.RETRY })
        assertEquals(1, results.count { it == PublicationResult.FAILED })
        assertEquals(2, results.count { it == PublicationResult.PUBLISHED })
        assertEquals(5, db.queryForObject(
            "SELECT attempts FROM task_event_outbox WHERE failed_at IS NOT NULL", Int::class.java,
        ))
        assertNull(outbox.claim())
        db.update("UPDATE task_event_outbox SET failed_at=NULL,attempts=0,available_at=now() WHERE failed_at IS NOT NULL")
        val seen = mutableListOf<TaskMessage>()
        PublishTaskEvents(outbox) { seen.add(it) }.execute {}
        assertEquals(reminder, (seen.single().event as ReminderScheduled).reminderId)
        assertNull(outbox.claim())
    }

    @Test
    fun `publishers cannot claim the same message`() {
        val barrier = CyclicBarrier(2)
        Executors.newFixedThreadPool(2).use { pool ->
            val claims = List(2) {
                pool.submit<Publication?> {
                    barrier.await(5, TimeUnit.SECONDS)
                    outbox.claim()
                }
            }
            val publication = claims.mapNotNull { it.get(10, TimeUnit.SECONDS) }.single()
            assertTrue(outbox.acknowledge(publication))
        }
    }

    @Test
    fun `retention preserves failed events and publishes queue depths`(
        @Autowired registry: MeterRegistry,
        @Autowired purge: PurgeExpiredRecords,
    ) {
        fun depth(state: String) = registry.find("taskflow.queue.items").tags("queue", "outbox", "state", state).gauge()?.value()
        await().atMost(5, TimeUnit.SECONDS).until { depth("ready") == 1.0 }
        db.update("UPDATE task_event_outbox SET published_at=now()-interval '8 days'")
        db.update(
            """INSERT INTO task_event_outbox(task_id,kind,occurred_at,failed_at)
               VALUES (gen_random_uuid(),'TASK_COMPLETED',now()-interval '40 days',now()-interval '39 days')""",
        )
        purge.execute()
        assertEquals(listOf(true), db.queryForList("SELECT failed_at IS NOT NULL FROM task_event_outbox", Boolean::class.java))
        await().atMost(5, TimeUnit.SECONDS).until { depth("ready") == 0.0 && depth("failed") == 1.0 }
    }

    @Test
    fun `a date edit started before a delivery cannot move a sent notice to the future`() {
        val owner = UUID.randomUUID()
        db.update(
            """INSERT INTO users(id,name,email,password_hash,status,verified,created_at)
               VALUES (?,'Ana',?,'unused','ACTIVE',true,now())""", owner, "$owner@example.org",
        )
        db.update(
            """INSERT INTO tasks(id,owner_id,title,status,created_at,due_date)
               VALUES (?,?,'Privada','PENDING',now(),current_date+1)""", task, owner,
        )
        db.dataSource!!.connection.use { edit ->
            edit.autoCommit = false
            edit.createStatement().use { it.execute("SELECT transaction_timestamp()") }
            db.update(
                """INSERT INTO task_reminders(id,task_id,user_id,remind_at,time_zone,email_status)
                   VALUES (?,?,?,clock_timestamp(),'UTC','SENT')""", reminder, task, owner,
            )
            edit.prepareStatement("UPDATE tasks SET due_date=due_date+1 WHERE id=?").use {
                it.setObject(1, task)
                assertEquals(1, it.executeUpdate())
            }
            edit.commit()
        }
        assertEquals(0, db.queryForObject("SELECT count(*) FROM task_reminders WHERE task_id=?", Int::class.java, task))
    }
}
