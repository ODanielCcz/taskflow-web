package com.danidev.taskflow.integration

import com.danidev.taskflow.notification.application.MaintainQueues
import com.danidev.taskflow.notification.infrastructure.adapter.input.scheduling.ReminderMetrics
import io.micrometer.core.instrument.simple.SimpleMeterRegistry
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.transaction.annotation.Transactional
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

@Transactional
class ReminderWindowTest : NotificationFixture() {
    @Autowired private lateinit var queues: MaintainQueues

    @Test
    fun `one row per reminder after the full allowance even across retries and missing dates`() {
        // now() is constant for the test transaction. Include the upper bound and exclude the lower.
        db.update(
            """INSERT INTO notification_delivery(
                   reminder_id,task_id,due_at,next_attempt_at,state,attempts,smtp_accepted_at,permission_deferred
               )
               SELECT gen_random_uuid(),gen_random_uuid(),due,now(),status,tries,due+delay*interval '1 second',deferred
               FROM (VALUES
                   ('SENT', 1, 120, 120, false), ('SENT', 3, 86400, 0, false),
                   ('SENT', 1, 86520, 1, false), ('SENT', 1, 119, 1, false),
                   ('SENT', 1, 180, 121, false), ('SENT', 1, 180, NULL, false),
                   ('SENT', 1, 180, -1, false), ('UNKNOWN', 1, 180, NULL, false),
                   ('FAILED', 3, 180, NULL, false), ('RETRY', 1, 240, NULL, false),
                   ('PENDING', 0, 300, NULL, true), ('PENDING', 0, 150, NULL, false),
                   ('PENDING', 0, -900, NULL, false), ('CANCELLED', 0, 180, NULL, false),
                   ('SKIPPED', 1, 180, NULL, false)
               ) AS test(status,tries,age,delay,deferred)
               CROSS JOIN LATERAL (SELECT now()-age*interval '1 second' AS due) x""",
        )
        val registry = SimpleMeterRegistry()
        val metrics = ReminderMetrics(queues, registry)
        metrics.sample()
        val expected = mapOf(
            "on_time" to 2, "late" to 1, "unknown" to 1, "failed" to 1, "pending" to 1,
            "deferred" to 1, "unconfirmed" to 1, "omitted" to 2, "unmeasured" to 1, "clock_skew" to 1,
        )
        assertEquals(expected.size, registry.find("taskflow.reminder.window").gauges().size)
        for ((outcome, count) in expected) {
            val metric = registry.get("taskflow.reminder.window").tag("outcome", outcome).gauge()
            assertEquals(count.toDouble(), metric.value(), outcome)
            assertEquals(1, metric.id.tags.size)
        }
        assertEquals(120.9, registry.get("taskflow.reminder.delay.p95.seconds").gauge().value(), 0.0001)
        assertEquals(240.0, registry.get("taskflow.reminder.oldest.seconds").gauge().value())
        assertEquals(
            db.queryForObject("SELECT extract(epoch FROM now())", Double::class.java),
            registry.get("taskflow.reminder.sample.timestamp.seconds").gauge().value(),
        )
        db.update("DELETE FROM notification_delivery")
        // Scraping keeps the last closed sample and never reads through to the database.
        assertEquals(240.0, registry.get("taskflow.reminder.oldest.seconds").gauge().value())
        metrics.sample()
        assertEquals(0.0, registry.get("taskflow.reminder.oldest.seconds").gauge().value())
        assertNull(registry.find("taskflow.reminder.delay.p95.seconds").gauge())
        for (gauge in registry.find("taskflow.reminder.window").gauges()) assertEquals(0.0, gauge.value())
    }

    @Test
    fun `an unresolved reminder remains visible even outside the window or below the traffic threshold`() {
        db.update(
            """INSERT INTO notification_delivery(reminder_id,task_id,due_at,next_attempt_at,state,attempts,token,lease_until)
               SELECT gen_random_uuid(),gen_random_uuid(),now()-age*interval '1 second',now(),status,tries,gen_random_uuid(),now()
               FROM (VALUES ('RESERVED',0,180),('SENDING',1,240),('SENDING',1,90000)) t(status,tries,age)""",
        )
        val registry = SimpleMeterRegistry()
        val metrics = ReminderMetrics(queues, registry)
        metrics.sample()
        assertEquals(90000.0, registry.get("taskflow.reminder.oldest.seconds").gauge().value())
        assertEquals(1.0, registry.get("taskflow.reminder.window").tag("outcome", "pending").gauge().value())
        assertEquals(1.0, registry.get("taskflow.reminder.window").tag("outcome", "unconfirmed").gauge().value())
        assertNull(registry.find("taskflow.reminder.delay.p95.seconds").gauge())
        db.update(
            """UPDATE notification_delivery SET state='SENT', token=NULL, lease_until=NULL,
               smtp_accepted_at=due_at+interval '10 seconds' WHERE attempts=1""",
        )
        metrics.sample()
        val p95 = assertNotNull(registry.find("taskflow.reminder.delay.p95.seconds").gauge())
        assertEquals(10.0, p95.value())
        assertEquals(180.0, registry.get("taskflow.reminder.oldest.seconds").gauge().value())
    }
}
