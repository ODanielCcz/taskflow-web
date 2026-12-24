package com.danidev.taskflow.integration

import com.danidev.taskflow.notification.application.DispatchReminders
import com.danidev.taskflow.notification.application.port.output.*
import com.danidev.taskflow.notification.domain.DeliveryDecision
import io.micrometer.core.instrument.MeterRegistry
import org.awaitility.Awaitility.await
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import java.time.Clock
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class DeliveryStoreTest : NotificationFixture() {
    @Autowired private lateinit var registry: MeterRegistry

    private fun receipt() = db.queryForObject(
        "SELECT email_status FROM task_reminders WHERE id=?", String::class.java, reminder,
    )

    @Test
    fun `consent revoked while the reminder row is locked is respected before SMTP`() {
        publisher.execute {}
        db.dataSource!!.connection.use { hold ->
            hold.autoCommit = false
            val pid = hold.prepareStatement("SELECT pg_backend_pid() FROM task_reminders WHERE id=? FOR UPDATE").use { q ->
                q.setObject(1, reminder)
                q.executeQuery().use { r -> assertTrue(r.next()); r.getInt(1) }
            }
            val run = CompletableFuture.runAsync { worker().execute() }
            try {
                await().atMost(5, TimeUnit.SECONDS).until {
                    db.queryForObject(
                        "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE ?=ANY(pg_blocking_pids(pid)))",
                        Boolean::class.java, pid,
                    )!!
                }
                db.update("UPDATE user_preferences SET email_notifications=false WHERE user_id=?", owner)
            } finally {
                hold.rollback()
            }
            run.get(5, TimeUnit.SECONDS)
        }
        assertEquals(0, calls.get())
        assertNull(receipt())
    }

    @Test
    fun `an expired retry ends in failure without another attempt`() {
        db.update("UPDATE task_reminders SET remind_at=now()-interval '16 minutes' WHERE id=?", reminder)
        publisher.execute {}
        db.update("UPDATE task_reminders SET email_status='CLAIMED' WHERE id=?", reminder)
        db.update("UPDATE notification_delivery SET state='RETRY',attempts=1 WHERE reminder_id=?", reminder)
        worker().execute()
        assertEquals(0, calls.get())
        assertEquals("FAILED", state())
        assertEquals("FAILED", receipt())
    }

    @Test
    fun `an initial opt in within the original fifteen minute window still qualifies`() {
        publisher.execute {}
        db.update("UPDATE user_preferences SET email_notifications=false WHERE user_id=?", owner)
        worker().execute()
        assertEquals(0, calls.get())
        assertNull(receipt())
        assertEquals("PENDING", state())
        db.update("UPDATE user_preferences SET email_notifications=true WHERE user_id=?", owner)
        db.update("UPDATE notification_delivery SET next_attempt_at=now() WHERE reminder_id=?", reminder)
        worker().execute()
        assertEquals(1, calls.get())
        assertEquals("SENT", receipt())
    }

    @Test
    fun `a backlog of overdue messages does not consume the fifty live delivery slots`() {
        publisher.execute {}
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
    fun `a reclaimed reservation fences the previous worker and only one worker starts SMTP`() {
        publisher.execute {}
        val first = requireNotNull(queue.claim())
        assertNull(queue.claim())
        db.update("UPDATE notification_delivery SET lease_until=now()-interval '1 second' WHERE reminder_id=?", reminder)
        val second = requireNotNull(queue.claim())
        assertNotEquals(first.token, second.token)
        assertEquals(1, second.attempt)
        assertTrue(queue.begin(first, current) is StartDelivery.Withheld)
        assertTrue(queue.begin(second, current) is StartDelivery.Ready)
        assertFalse(queue.finish(first, DeliveryDecision.FAILED))
        assertTrue(queue.finish(second, DeliveryDecision.SENT))
        assertFalse(queue.finish(second, DeliveryDecision.UNKNOWN))
        assertEquals("SENT", receipt())
        assertNull(queue.claim())
    }

    @Test
    fun `a crash after SMTP started is uncertain even if the previous worker responds later`() {
        publisher.execute {}
        val item = requireNotNull(queue.claim())
        assertTrue(queue.begin(item, current) is StartDelivery.Ready)
        assertEquals("CLAIMED", receipt())
        db.update("UPDATE notification_delivery SET lease_until=now()-interval '1 second' WHERE reminder_id=?", reminder)
        worker().execute()
        assertEquals("UNKNOWN", state())
        assertEquals("FAILED", receipt())
        assertFalse(queue.finish(item, DeliveryDecision.SENT))
        assertNull(queue.claim())
        assertEquals(0, calls.get())
    }

    @Test
    fun `the previous receipt cannot change a replacement created during SMTP`() {
        publisher.execute {}
        val item = requireNotNull(queue.claim())
        assertTrue(queue.begin(item, current) is StartDelivery.Ready)
        val next = UUID.randomUUID()
        db.update(
            "UPDATE task_reminders SET id=?,email_status=NULL,remind_at=now()+interval '1 hour' WHERE id=?", next, reminder,
        )
        publisher.execute {}
        assertTrue(queue.finish(item, DeliveryDecision.SENT))
        assertNull(db.queryForObject("SELECT email_status FROM task_reminders WHERE id=?", String::class.java, next))
        assertNull(queue.claim())
    }

    @Test
    fun `two workers cannot both send while SMTP holds the first message`() {
        publisher.execute {}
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
        publisher.execute {}
        response = MailOutcome.RETRYABLE
        for (attempt in 1..3) {
            worker().execute()
            assertEquals(attempt, calls.get())
            assertEquals(if (attempt == 3) "FAILED" else "RETRY", state())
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
        await().atMost(5, TimeUnit.SECONDS).until { depth("outbox", "ready") == 1.0 }
        publisher.execute {}
        await().atMost(5, TimeUnit.SECONDS).until { depth("outbox", "ready") == 0.0 && depth("email", "ready") == 1.0 }
        response = MailOutcome.UNKNOWN
        worker().execute()
        db.update("UPDATE task_event_outbox SET published_at=NULL,failed_at=now() WHERE task_id=?", task)
        await().atMost(5, TimeUnit.SECONDS).until {
            depth("email", "unknown") == 1.0 && depth("email", "ready") == 0.0 && depth("outbox", "failed") == 1.0
        }
        assertEquals(0.0, depth("email", "failed"))
    }

    @Test
    fun `a date edit started before a delivery cannot move a sent notice to the future`() {
        db.update("UPDATE tasks SET due_date=current_date+1 WHERE id=?", task)
        db.dataSource!!.connection.use { edit ->
            edit.autoCommit = false
            edit.createStatement().use { it.execute("SELECT transaction_timestamp()") }
            // The editor's transaction predates the reminder. Another connection sends it before the edit.
            db.update("UPDATE task_reminders SET remind_at=clock_timestamp() WHERE id=?", reminder)
            publisher.execute {}
            worker().execute()
            assertEquals("SENT", receipt())
            edit.prepareStatement("UPDATE tasks SET due_date=due_date+1 WHERE id=?").use {
                it.setObject(1, task)
                assertEquals(1, it.executeUpdate())
            }
            edit.commit()
        }
        assertEquals(0, db.queryForObject("SELECT count(*) FROM task_reminders WHERE task_id=?", Int::class.java, task))
        publisher.execute {}
        assertEquals("SENT", state())
        assertNull(queue.claim())
    }

    @Test
    fun `fifty deferred checks leave room for a permitted delivery during the same run`() {
        val optedOut = UUID.randomUUID()
        db.update(
            """INSERT INTO users(id,name,email,password_hash,status,verified,created_at)
               VALUES (?,'Leo',?,'unused','ACTIVE',true,now())""", optedOut, "$optedOut@example.org",
        )
        db.update("INSERT INTO user_preferences(user_id,email_notifications) VALUES (?,false)", optedOut)
        db.update(
            """INSERT INTO tasks(id,owner_id,title,status,created_at)
               SELECT gen_random_uuid(),?,'Privada','PENDING',now() FROM generate_series(1,50)""", optedOut,
        )
        db.update(
            """INSERT INTO task_reminders(id,task_id,user_id,remind_at,time_zone)
               SELECT gen_random_uuid(),id,owner_id,now()-interval '10 minutes','UTC' FROM tasks WHERE owner_id=?""", optedOut,
        )
        publisher.execute {}
        worker().execute()
        assertEquals(1, calls.get())
        assertEquals("SENT", state())
        assertEquals(50, db.queryForObject("SELECT count(*) FROM notification_delivery WHERE state='PENDING'", Int::class.java))
    }
}
