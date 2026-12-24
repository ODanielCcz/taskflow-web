package com.danidev.taskflow.integration

import com.danidev.taskflow.notification.application.port.output.MailOutcome
import com.danidev.taskflow.notification.application.port.output.ReminderMailer
import io.micrometer.core.instrument.MeterRegistry
import org.awaitility.Awaitility.await
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Primary
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.transaction.support.TransactionSynchronizationManager
import java.util.UUID
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

@SpringBootTest(properties = [
    "spring.datasource.url=jdbc:tc:taskflowpg:17-bookworm:///mail_worker",
    "taskflow.events.delay=75", "taskflow.reminders.delay=100", "spring.mail.port=1",
])
class ReminderWorkerTest {
    @Autowired private lateinit var db: JdbcTemplate
    @Autowired private lateinit var smtp: TestTransport
    @Autowired private lateinit var registry: MeterRegistry

    @TestConfiguration(proxyBeanMethods = false)
    class Configuration {
        @Bean @Primary
        fun smtp() = TestTransport()
    }

    class TestTransport : ReminderMailer {
        val calls = ConcurrentLinkedQueue<Attempt>()
        val release = CountDownLatch(1)

        override fun send(deliveryId: UUID, address: String, title: String): MailOutcome {
            calls.add(Attempt(deliveryId, address, title, TransactionSynchronizationManager.isActualTransactionActive()))
            check(release.await(15, TimeUnit.SECONDS))
            return if (calls.size == 1) MailOutcome.RETRYABLE else MailOutcome.ACCEPTED
        }
    }

    data class Attempt(val id: UUID, val address: String, val title: String, val transaction: Boolean)

    @Test
    fun `retry uses a stable identity and current content outside the database transaction`() {
        val owner = UUID.randomUUID()
        val task = UUID.randomUUID()
        val id = UUID.randomUUID()
        val email = "$owner@example.org"
        db.update(
            """INSERT INTO users(id,name,email,password_hash,status,verified,created_at)
               VALUES (?,'Ana',?,'unused','ACTIVE',true,now())""", owner, email,
        )
        db.update("INSERT INTO user_preferences(user_id,email_notifications) VALUES (?,true)", owner)
        db.update(
            """INSERT INTO tasks(id,owner_id,title,status,created_at)
               VALUES (?,?,'Original','PENDING',now())""", task, owner,
        )
        db.update(
            """INSERT INTO task_reminders(id,task_id,user_id,remind_at,time_zone)
               VALUES (?,?,?,now()-interval '1 minute','UTC')""", id, task, owner,
        )
        fun state() = db.queryForList(
            "SELECT state FROM notification_delivery WHERE reminder_id=?", String::class.java, id,
        ).singleOrNull()
        // Pausing the SMTP transport must not stop publication of other tasks.
        try {
            await().atMost(6, TimeUnit.SECONDS).untilAsserted { assertEquals(1, smtp.calls.size) }
            val other = UUID.randomUUID()
            db.update("INSERT INTO task_event_outbox(kind,task_id) VALUES ('TASK_COMPLETED',?)", other)
            await().atMost(4, TimeUnit.SECONDS).untilAsserted {
                assertEquals(true, db.queryForObject(
                    "SELECT published_at IS NOT NULL FROM task_event_outbox WHERE task_id=?", Boolean::class.java, other,
                ))
            }
        } finally {
            smtp.release.countDown()
        }
        await().atMost(6, TimeUnit.SECONDS).untilAsserted { assertEquals("RETRY", state()) }
        assertEquals(listOf(Attempt(id, email, "Original", false)), smtp.calls.toList())
        assertEquals("CLAIMED", db.queryForObject("SELECT email_status FROM task_reminders WHERE id=?", String::class.java, id))
        assertTrue(db.queryForObject(
            "SELECT next_attempt_at>=updated_at+interval '29 seconds' FROM notification_delivery WHERE reminder_id=?",
            Boolean::class.java, id,
        )!!)
        db.update("UPDATE tasks SET title='Corregido' WHERE id=?", task)
        db.update("UPDATE notification_delivery SET next_attempt_at=now() WHERE reminder_id=?", id)
        await().atMost(6, TimeUnit.SECONDS).untilAsserted { assertEquals("SENT", state()) }
        assertEquals(2, smtp.calls.size)
        assertEquals(Attempt(id, email, "Corregido", false), smtp.calls.last())
        assertEquals("SENT", db.queryForObject("SELECT email_status FROM task_reminders WHERE id=?", String::class.java, id))
        await().atMost(3, TimeUnit.SECONDS).untilAsserted {
            for (result in listOf("retry", "sent")) {
                assertEquals(1.0, registry.find("taskflow.notification.delivery").tag("result", result).counter()?.count())
            }
        }
        assertEquals(2.0, registry.get("taskflow.outbox.events").tag("result", "published").counter().count())
        assertEquals(2L, registry.get("taskflow.notification.smtp").timers().sumOf { it.count() })
        assertFalse(registry.meters.any { meter -> meter.id.tags.any { it.value.contains(email) || it.value.contains(id.toString()) } })
    }
}
