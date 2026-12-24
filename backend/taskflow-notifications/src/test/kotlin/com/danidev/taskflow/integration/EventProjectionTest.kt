package com.danidev.taskflow.integration

import com.danidev.taskflow.notification.application.port.output.NotificationSchedule
import com.danidev.taskflow.notification.application.port.output.QueueMaintenance
import com.danidev.taskflow.notification.domain.*
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import java.time.Instant
import java.util.UUID
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class EventProjectionTest : NotificationFixture() {
    @Test
    fun `an acknowledgement lost after delivery can be replayed without sending twice`() {
        consumer.accept(scheduled)
        worker().execute()
        consumer.accept(scheduled)
        consumer.accept(scheduled.copy(id = UUID.randomUUID(), sequence = 2))
        worker().execute()
        assertEquals(1, calls.get())
        assertEquals("SENT", state())
        assertEquals(2, db.queryForObject("SELECT count(*) FROM notification_inbox", Int::class.java))
    }

    @Test
    fun `the inbox and its delivery roll back together on consumer failure`(@Autowired store: NotificationSchedule) {
        assertThrows(IllegalStateException::class.java) {
            store.once(scheduled) {
                store.schedule(task, reminder, dueAt, scheduled.sequence)
                error("Projection interrupted")
            }
        }
        for (table in listOf("notification_inbox", "notification_delivery")) {
            assertEquals(0, db.queryForObject("SELECT count(*) FROM $table", Int::class.java))
        }
        consumer.accept(scheduled)
        assertEquals("PENDING", state())
    }

    @Test
    fun `an out of order cancellation or completion cannot be undone by a stale schedule`() {
        consumer.accept(message(ReminderCancelled(task, reminder), 2))
        consumer.accept(scheduled)
        assertNull(state())
        val other = UUID.randomUUID()
        consumer.accept(message(TaskCompleted(task), 4))
        consumer.accept(message(ReminderScheduled(task, other, dueAt), 3))
        assertNull(queue.claim())
    }

    @Test
    fun `a replay cannot shift the newer due date backwards or suppress a different reminder`() {
        val later = Instant.now().plusSeconds(86400)
        consumer.accept(message(ReminderScheduled(task, reminder, later), 3))
        consumer.accept(scheduled)
        assertNull(queue.claim())
        val second = UUID.randomUUID()
        consumer.accept(message(ReminderScheduled(task, second, dueAt), 2))
        assertEquals(second, queue.claim()?.reservation?.id)
    }

    @Test
    fun `concurrent deliveries and cancellations serialize per task and deduplicate by event id`() {
        val barrier = CyclicBarrier(3)
        val cancelled = message(ReminderCancelled(task, reminder), 2)
        Executors.newFixedThreadPool(3).use { pool ->
            val consumers = listOf(scheduled, scheduled, cancelled).map { event ->
                pool.submit {
                    barrier.await(5, TimeUnit.SECONDS)
                    consumer.accept(event)
                }
            }
            consumers.forEach { it.get(10, TimeUnit.SECONDS) }
        }
        assertEquals(2, db.queryForObject("SELECT count(*) FROM notification_inbox", Int::class.java))
        assertNull(queue.claim())
    }

    @Test
    fun `completion independently invalidates a reservation even after authorization`() {
        consumer.accept(scheduled)
        val reservation = requireNotNull(queue.claim()).reservation
        consumer.accept(message(TaskCompleted(task), 2))
        assertEquals("CANCELLED", state())
        assertFalse(queue.begin(reservation))
        assertNull(queue.claim())
    }

    @Test
    fun `unsupported event versions and invalid sequence are never acknowledged`() {
        assertThrows(IllegalArgumentException::class.java) { consumer.accept(scheduled.copy(schemaVersion = 2)) }
        assertThrows(IllegalArgumentException::class.java) { consumer.accept(scheduled.copy(sequence = 0)) }
        assertEquals(0, db.queryForObject("SELECT count(*) FROM notification_inbox", Int::class.java))
        consumer.accept(scheduled)
        assertEquals("PENDING", state())
    }

    @Test
    fun `retention keeps active deliveries unresolved receipts and uncertain sends`(@Autowired maintenance: QueueMaintenance) {
        consumer.accept(scheduled)
        worker().execute()
        db.update("UPDATE notification_inbox SET received_at=now()-interval '31 days'")
        db.update("UPDATE notification_delivery SET updated_at=now()-interval '31 days'")
        db.update(
            """INSERT INTO notification_delivery(reminder_id,task_id,due_at,next_attempt_at,updated_at,state)
               SELECT gen_random_uuid(),gen_random_uuid(),now(),now(),now()-interval '31 days',s
               FROM unnest(ARRAY['PENDING','FAILED','SKIPPED','SENT','CANCELLED','UNKNOWN']) s""",
        )
        maintenance.purgeExpired()
        assertEquals(0, db.queryForObject("SELECT count(*) FROM notification_inbox", Int::class.java))
        assertEquals(
            listOf("PENDING", "SENT", "UNKNOWN"),
            db.queryForList("SELECT state FROM notification_delivery ORDER BY state", String::class.java),
        )
    }
}
