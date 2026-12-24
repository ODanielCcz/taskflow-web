package com.danidev.taskflow.integration

import com.danidev.taskflow.notification.application.port.output.*
import com.danidev.taskflow.shared.application.PurgeExpiredRecords
import com.danidev.taskflow.task.api.event.ReminderScheduled
import com.danidev.taskflow.task.api.event.TaskEventConsumer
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
import java.util.concurrent.atomic.AtomicInteger

class EventProjectionTest : NotificationFixture() {
    @Autowired private lateinit var outbox: TaskOutbox
    @Autowired private lateinit var consumer: TaskEventConsumer

    @Test
    fun `a delayed acknowledgement after delivery can be replayed without sending twice`() {
        val original = requireNotNull(outbox.claim())
        consumer.accept(original.message)
        worker().execute()
        db.update("UPDATE task_event_outbox SET available_at=now() WHERE event_id=?", original.message.id)
        val replay = requireNotNull(outbox.claim())
        assertEquals(original.message, replay.message)
        assertFalse(outbox.acknowledge(original))
        consumer.accept(replay.message)
        assertTrue(outbox.acknowledge(replay))
        worker().execute()
        assertEquals(1, calls.get())
        assertEquals("SENT", state())
        assertEquals(1, db.queryForObject("SELECT count(*) FROM notification_inbox", Int::class.java))
        assertNull(outbox.claim())
    }

    @Test
    fun `the inbox and its delivery roll back together on consumer failure`(@Autowired store: NotificationSchedule) {
        val message = requireNotNull(outbox.claim()).message
        assertThrows(IllegalStateException::class.java) {
            store.once(message.id) {
                store.schedule(task, reminder, message.occurredAt)
                error("Projection interrupted")
            }
        }
        for (table in listOf("notification_inbox", "notification_delivery")) {
            assertEquals(0, db.queryForObject("SELECT count(*) FROM $table", Int::class.java))
        }
        consumer.accept(message)
        assertEquals("PENDING", state())
    }

    @Test
    fun `a failing event blocks only its task until retry exhaustion and can be replayed`() {
        val results = mutableListOf<PublicationResult>()
        val other = UUID.randomUUID()
        val flaky = PublishTaskEvents(outbox) { message ->
            if (message.event is ReminderScheduled) error("Projection unavailable")
            consumer.accept(message)
        }
        db.update("DELETE FROM task_reminders WHERE id=?", reminder)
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
        publisher.execute {}
        worker().execute()
        assertEquals(0, calls.get())
        assertEquals(0, db.queryForObject("SELECT count(*) FROM notification_delivery", Int::class.java))
        assertEquals(3, db.queryForObject("SELECT count(*) FROM notification_inbox", Int::class.java))
    }

    @Test
    fun `replaying a cancelled future reminder cannot recreate pending work`() {
        val future = UUID.randomUUID()
        db.update(
            "UPDATE task_reminders SET id=?,remind_at=now()+interval '2 years' WHERE id=?", future, reminder,
        )
        val scheduled = mutableListOf<TaskMessage>()
        PublishTaskEvents(outbox) {
            if ((it.event as? ReminderScheduled)?.reminderId == future) scheduled.add(it) else consumer.accept(it)
        }.execute {}
        db.update("DELETE FROM task_reminders WHERE id=?", future)
        publisher.execute {}
        consumer.accept(scheduled.single())
        assertEquals(0, db.queryForObject(
            "SELECT count(*) FROM notification_delivery WHERE reminder_id=? AND state='PENDING'", Int::class.java, future,
        ))
    }

    @Test
    fun `concurrent publishers reserve once and duplicate consumers run the projection once`(@Autowired store: NotificationSchedule) {
        val projections = AtomicInteger()
        val barrier = CyclicBarrier(2)
        Executors.newFixedThreadPool(2).use { pool ->
            val claims = List(2) {
                pool.submit<Publication?> {
                    barrier.await(5, TimeUnit.SECONDS)
                    outbox.claim()
                }
            }
            val publication = claims.mapNotNull { it.get(10, TimeUnit.SECONDS) }.single()
            val consumers = List(2) {
                pool.submit {
                    barrier.await(5, TimeUnit.SECONDS)
                    store.once(publication.message.id) { projections.incrementAndGet() }
                }
            }
            consumers.forEach { it.get(10, TimeUnit.SECONDS) }
            assertEquals(1, projections.get())
            assertTrue(outbox.acknowledge(publication))
        }
    }

    @Test
    fun `completion independently invalidates any outstanding reservation of this task`() {
        publisher.execute {}
        val reservation = requireNotNull(queue.claim())
        db.update("INSERT INTO task_event_outbox(kind,task_id) VALUES ('TASK_COMPLETED',?)", task)
        publisher.execute {}
        assertEquals("CANCELLED", state())
        assertTrue(queue.begin(reservation, current) is StartDelivery.Withheld)
        assertNull(queue.claim())
    }

    @Test
    fun `unsupported event versions are never acknowledged as received`() {
        val message = requireNotNull(outbox.claim()).message
        assertThrows(IllegalArgumentException::class.java) { consumer.accept(message.copy(schemaVersion = 2)) }
        assertEquals(0, db.queryForObject("SELECT count(*) FROM notification_inbox", Int::class.java))
        consumer.accept(message)
        assertEquals("PENDING", state())
    }

    @Test
    fun `retention removes old receipts but keeps live failed and uncertain work`(@Autowired purge: PurgeExpiredRecords) {
        publisher.execute {}
        db.update("UPDATE task_event_outbox SET published_at=now()-interval '8 days'")
        db.update("UPDATE notification_inbox SET received_at=now()-interval '31 days'")
        db.update(
            """INSERT INTO task_event_outbox(task_id,kind,occurred_at,failed_at)
               VALUES (gen_random_uuid(),'TASK_COMPLETED',now()-interval '40 days',now()-interval '39 days')""",
        )
        db.update(
            """INSERT INTO notification_delivery(reminder_id,task_id,due_at,next_attempt_at,updated_at,state)
               SELECT gen_random_uuid(),gen_random_uuid(),now(),now(),now()-interval '31 days',s
               FROM unnest(ARRAY['FAILED','SKIPPED','SENT','CANCELLED','UNKNOWN']) s""",
        )
        purge.execute()
        assertEquals(0, db.queryForObject("SELECT count(*) FROM notification_inbox", Int::class.java))
        assertEquals(listOf(true), db.queryForList("SELECT failed_at IS NOT NULL FROM task_event_outbox", Boolean::class.java))
        assertEquals(
            listOf("PENDING", "UNKNOWN"),
            db.queryForList("SELECT state FROM notification_delivery ORDER BY state", String::class.java),
        )
    }
}
