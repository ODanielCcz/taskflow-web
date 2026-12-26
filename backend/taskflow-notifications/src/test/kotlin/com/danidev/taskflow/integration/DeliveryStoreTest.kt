package com.danidev.taskflow.integration

import com.danidev.taskflow.notification.application.DispatchReminders
import com.danidev.taskflow.notification.application.port.output.*
import com.danidev.taskflow.notification.domain.*
import io.micrometer.core.instrument.MeterRegistry
import org.awaitility.Awaitility.await
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import java.sql.Timestamp
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class DeliveryStoreTest : NotificationFixture() {
    @Autowired private lateinit var registry: MeterRegistry

    private fun acceptedAt(id: UUID = reminder) = db.queryForObject(
        "SELECT smtp_accepted_at FROM notification_delivery WHERE reminder_id=?", Timestamp::class.java, id,
    )?.toInstant()

    private fun permissionDeferred() = db.queryForObject(
        "SELECT permission_deferred FROM notification_delivery WHERE reminder_id=?", Boolean::class.java, reminder,
    )

    @Test
    fun `only the accepted attempt records the observed instant against the original due time`() {
        val due = Instant.ofEpochSecond(dueAt.epochSecond, 123_456_000)
        val observed = due.plusSeconds(120)
        consumer.accept(message(ReminderScheduled(task, reminder, due), 1))
        response = MailOutcome.RETRYABLE
        worker().execute()
        assertEquals("RETRY", state())
        assertNull(acceptedAt())
        assertNull(receipt())
        db.update("UPDATE notification_delivery SET next_attempt_at=now() WHERE reminder_id=?", reminder)
        val retry = DispatchReminders(queue, current, { _, _, _ ->
            assertEquals("SENDING", state())
            assertNull(acceptedAt())
            MailOutcome.ACCEPTED
        }, metrics, Clock.fixed(observed, ZoneOffset.UTC))
        retry.execute()
        assertEquals("SENT", state())
        assertEquals("SENT", receipt())
        assertEquals(observed, acceptedAt())
        assertEquals(due, db.queryForObject(
            "SELECT due_at FROM notification_delivery WHERE reminder_id=?", Timestamp::class.java, reminder,
        )?.toInstant())
    }

    @Test
    fun `only a newer schedule clears an earlier permission deferral`() {
        consumer.accept(message(ReminderScheduled(task, reminder, dueAt), 3))
        permission = Authorization.Defer
        worker().execute()
        assertEquals(true, permissionDeferred())
        consumer.accept(scheduled)
        assertEquals(true, permissionDeferred())
        consumer.accept(message(ReminderScheduled(task, reminder, dueAt.plusSeconds(3600)), 4))
        assertEquals(false, permissionDeferred())
        assertNull(queue.claim())
    }

    @Test
    fun `failed authorization retries without counting an SMTP attempt or losing the delivery id`() {
        consumer.accept(scheduled)
        permission = Authorization.Unavailable
        worker().execute()
        assertEquals(0, calls.get())
        assertEquals("PENDING", state())
        assertEquals(false, permissionDeferred())
        assertNull(receipt())
        assertNull(queue.claim())
        val first = db.queryForObject("SELECT delivery_id FROM notification_delivery", UUID::class.java)
        db.update("UPDATE notification_delivery SET next_attempt_at=now()")
        val again = requireNotNull(queue.claim()).reservation
        assertEquals(first, again.deliveryId)
        assertEquals(1, again.attempt)
    }

    @Test
    fun `an unavailable authorization after a transient mail failure preserves the retry without sending`() {
        consumer.accept(scheduled)
        response = MailOutcome.RETRYABLE
        worker().execute()
        db.update("UPDATE notification_delivery SET next_attempt_at=now() WHERE reminder_id=?", reminder)
        permission = Authorization.Unavailable
        worker().execute()
        assertEquals("RETRY", state())
        assertEquals(1, calls.get())
        assertEquals(false, permissionDeferred())
        assertNull(receipt())
        assertNull(queue.claim())
    }

    @Test
    fun `an expired retry ends in failure without another attempt`() {
        consumer.accept(message(ReminderScheduled(task, reminder, dueAt.minusSeconds(1000)), 1))
        db.update("UPDATE notification_delivery SET state='RETRY',attempts=1 WHERE reminder_id=?", reminder)
        worker().execute()
        assertEquals(0, calls.get())
        assertEquals("FAILED", state())
        assertEquals("FAILED", receipt())
    }

    @Test
    fun `an initial opt in within the original fifteen minute window still qualifies`() {
        consumer.accept(scheduled)
        permission = Authorization.Defer
        worker().execute()
        assertEquals(0, calls.get())
        assertNull(receipt())
        assertEquals("PENDING", state())
        assertEquals(true, permissionDeferred())
        permission = Authorization.Unavailable
        db.update("UPDATE notification_delivery SET next_attempt_at=now() WHERE reminder_id=?", reminder)
        worker().execute()
        assertEquals(true, permissionDeferred())
        permission = Authorization.Ready("ana@example.org", "Privada")
        db.update("UPDATE notification_delivery SET next_attempt_at=now() WHERE reminder_id=?", reminder)
        worker().execute()
        assertEquals(1, calls.get())
        assertEquals("SENT", receipt())
        assertEquals(false, permissionDeferred())
    }

    @Test
    fun `a backlog of overdue messages does not consume the fifty live delivery slots`() {
        consumer.accept(scheduled)
        db.update(
            """INSERT INTO notification_delivery(reminder_id,task_id,due_at,next_attempt_at)
               SELECT gen_random_uuid(),gen_random_uuid(),now()-interval '1 day',now()-interval '1 day'
               FROM generate_series(1,1500)""",
        )
        worker().execute()
        assertEquals(1, calls.get())
        assertEquals("SENT", state())
        assertNull(queue.claim())
    }

    @Test
    fun `a new delivery requires an observation exactly when the mailer accepted it`() {
        consumer.accept(scheduled)
        val item = requireNotNull(queue.claim()).reservation
        assertTrue(queue.begin(item))
        assertThrows(IllegalArgumentException::class.java) { queue.finish(item, DeliveryDecision.SENT, null) }
        assertThrows(IllegalArgumentException::class.java) { queue.finish(item, DeliveryDecision.FAILED, item.dueAt) }
        assertEquals("SENDING", state())
        assertNull(acceptedAt())
        assertNull(receipt())
    }

    @Test
    fun `an expired reservation competes with pending work by due order and ignores live leases`() {
        consumer.accept(scheduled)
        val old = requireNotNull(queue.claim()).reservation
        val newer = UUID.randomUUID()
        val earlier = UUID.randomUUID()
        consumer.accept(message(ReminderScheduled(UUID.randomUUID(), newer, dueAt.plusSeconds(10)), 1))
        consumer.accept(message(ReminderScheduled(UUID.randomUUID(), earlier, dueAt.minusSeconds(10)), 1))
        db.update("UPDATE notification_delivery SET lease_until=now()-interval '1 second' WHERE reminder_id=?", reminder)
        assertEquals(earlier, queue.claim()?.reservation?.id)
        val reclaimed = requireNotNull(queue.claim()).reservation
        assertEquals(reminder, reclaimed.id)
        assertNotEquals(old.token, reclaimed.token)
        assertEquals(newer, queue.claim()?.reservation?.id)
        assertNull(queue.claim())
        assertFalse(queue.begin(old))
        assertTrue(queue.begin(reclaimed))
    }

    @Test
    fun `a reclaimed reservation fences the previous worker and only one worker starts SMTP`() {
        consumer.accept(scheduled)
        val first = requireNotNull(queue.claim()).reservation
        assertNull(queue.claim())
        db.update("UPDATE notification_delivery SET lease_until=now()-interval '1 second' WHERE reminder_id=?", reminder)
        val second = requireNotNull(queue.claim()).reservation
        assertNotEquals(first.token, second.token)
        assertEquals(1, second.attempt)
        assertFalse(queue.begin(first))
        assertTrue(queue.begin(second))
        val observed = second.dueAt.plusSeconds(70)
        assertFalse(queue.finish(first, DeliveryDecision.SENT, observed.minusSeconds(5)))
        assertNull(acceptedAt())
        assertNull(receipt())
        assertTrue(queue.finish(second, DeliveryDecision.SENT, observed))
        assertFalse(queue.finish(second, DeliveryDecision.SENT, observed.plusSeconds(3)))
        assertFalse(queue.finish(second, DeliveryDecision.UNKNOWN, null))
        assertEquals(observed, acceptedAt())
        assertEquals("SENT", receipt())
        assertNull(queue.claim())
    }

    @Test
    fun `a crash after SMTP started is uncertain even if the previous worker responds later`() {
        consumer.accept(scheduled)
        val item = requireNotNull(queue.claim()).reservation
        assertTrue(queue.begin(item))
        assertNull(receipt())
        db.update("UPDATE notification_delivery SET lease_until=now()-interval '1 second' WHERE reminder_id=?", reminder)
        worker().execute()
        assertEquals("UNKNOWN", state())
        assertEquals("FAILED", receipt())
        assertFalse(queue.finish(item, DeliveryDecision.SENT, item.dueAt.plusSeconds(130)))
        assertNull(acceptedAt())
        assertNull(queue.claim())
        assertEquals(0, calls.get())
    }

    @Test
    fun `the previous receipt cannot change a replacement created during SMTP`() {
        consumer.accept(scheduled)
        val item = requireNotNull(queue.claim()).reservation
        assertTrue(queue.begin(item))
        val next = UUID.randomUUID()
        consumer.accept(message(ReminderCancelled(task, reminder), 2))
        consumer.accept(message(ReminderScheduled(task, next, dueAt.plusSeconds(3600)), 3))
        val observed = item.dueAt.plusSeconds(65)
        assertTrue(queue.finish(item, DeliveryDecision.SENT, observed))
        assertEquals(observed, acceptedAt())
        assertEquals("SENT", receipt())
        assertNull(acceptedAt(next))
        assertEquals("PENDING", db.queryForObject("SELECT state FROM notification_delivery WHERE reminder_id=?", String::class.java, next))
        assertNull(queue.claim())
    }

    @Test
    fun `two workers cannot both send while SMTP holds the first message`() {
        consumer.accept(scheduled)
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val blocked = DispatchReminders(queue, current, { _, _, _ ->
            calls.incrementAndGet()
            entered.countDown()
            check(release.await(10, TimeUnit.SECONDS))
            MailOutcome.ACCEPTED
        }, metrics, Clock.systemUTC())
        val run = CompletableFuture.runAsync { blocked.execute() }
        try {
            assertTrue(entered.await(5, TimeUnit.SECONDS))
            assertEquals("SENDING", state())
            worker().execute()
            assertEquals(1, calls.get())
        } finally {
            release.countDown()
            run.get(10, TimeUnit.SECONDS)
        }
        assertEquals("SENT", receipt())
    }

    @Test
    fun `three transient failures stop further claims`() {
        consumer.accept(scheduled)
        response = MailOutcome.RETRYABLE
        for (attempt in 1..3) {
            worker().execute()
            assertEquals(attempt, calls.get())
            assertEquals(if (attempt == 3) "FAILED" else "RETRY", state())
            assertNull(acceptedAt())
            db.update("UPDATE notification_delivery SET next_attempt_at=now() WHERE reminder_id=?", reminder)
        }
        worker().execute()
        assertEquals(3, calls.get())
        assertEquals("FAILED", receipt())
        assertNull(queue.claim())
    }

    @Test
    fun `queue gauges reflect persisted work and uncertainty even when workers are disabled`() {
        fun depth(queue: String, state: String) =
            registry.find("taskflow.queue.items").tags("queue", queue, "state", state).gauge()?.value()
        consumer.accept(scheduled)
        await().atMost(5, TimeUnit.SECONDS).until { depth("email", "ready") == 1.0 }
        response = MailOutcome.UNKNOWN
        worker().execute()
        await().atMost(5, TimeUnit.SECONDS).until {
            depth("email", "unknown") == 1.0 && depth("email", "ready") == 0.0 && depth("receipts", "ready") == 1.0
        }
        assertEquals(0.0, depth("email", "failed"))
    }

    @Test
    fun `revoking consent stops a retry and queues an omitted receipt`() {
        consumer.accept(scheduled)
        response = MailOutcome.RETRYABLE
        worker().execute()
        assertNull(receipt())
        permission = Authorization.Defer
        db.update("UPDATE notification_delivery SET next_attempt_at=now()")
        worker().execute()
        assertEquals(1, calls.get())
        assertEquals("SKIPPED", state())
        assertEquals("OMITTED", receipt())
    }

    @Test
    fun `fifty deferred checks leave room for a permitted delivery during the same run`() {
        repeat(50) {
            consumer.accept(message(ReminderScheduled(UUID.randomUUID(), UUID.randomUUID(), dueAt.minusSeconds(30)), it + 2L))
        }
        consumer.accept(scheduled)
        worker().execute()
        assertEquals(1, calls.get())
        assertEquals("SENT", state())
        assertEquals(50, db.queryForObject("SELECT count(*) FROM notification_delivery WHERE state='PENDING'", Int::class.java))
    }
}
