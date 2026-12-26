package com.danidev.taskflow.integration

import com.danidev.taskflow.notification.application.ReceiptOutcome
import com.danidev.taskflow.notification.application.port.output.*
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
    "taskflow.receipts.enabled=true", "taskflow.receipts.delay=100", "taskflow.reminders.enabled=true", "taskflow.reminders.delay=100", "spring.mail.port=1",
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

    class TestTransport : ReminderMailer, CurrentReminder, ReceiptSender {
        @Volatile var title = "Original"
        val receipts = ConcurrentLinkedQueue<Receipt>()
        override fun authorize(reservation: com.danidev.taskflow.notification.domain.Reservation): Authorization {
            check(!TransactionSynchronizationManager.isActualTransactionActive())
            return Authorization.Ready("ana@example.org", title)
        }
        override fun send(receipt: Receipt): ReceiptOutcome {
            receipts.add(receipt)
            return ReceiptOutcome.ACCEPTED
        }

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
        val id = UUID.randomUUID()
        val email = "ana@example.org"
        db.update(
            """INSERT INTO notification_delivery(reminder_id,task_id,due_at,next_attempt_at)
               VALUES (?,gen_random_uuid(),now()-interval '1 minute',now())""", id,
        )
        fun state() = db.queryForList(
            "SELECT state FROM notification_delivery WHERE reminder_id=?", String::class.java, id,
        ).singleOrNull()
        // An SMTP call cannot delay reporting the result of an earlier delivery.
        val other = UUID.randomUUID()
        try {
            await().atMost(6, TimeUnit.SECONDS).untilAsserted { assertEquals(1, smtp.calls.size) }
            db.update(
                """INSERT INTO notification_delivery(reminder_id,task_id,due_at,next_attempt_at)
                   VALUES (?,gen_random_uuid(),now(),now())""", other,
            )
            db.update("UPDATE notification_delivery SET state='SENT' WHERE reminder_id=?", other)
            await().atMost(5, TimeUnit.SECONDS).untilAsserted {
                assertEquals(listOf(other), smtp.receipts.map { it.reminderId })
            }
        } finally {
            smtp.release.countDown()
        }
        await().atMost(6, TimeUnit.SECONDS).untilAsserted { assertEquals("RETRY", state()) }
        assertEquals(listOf(Attempt(id, email, "Original", false)), smtp.calls.toList())
        assertTrue(db.queryForObject(
            "SELECT next_attempt_at>=updated_at+interval '29 seconds' FROM notification_delivery WHERE reminder_id=?",
            Boolean::class.java, id,
        )!!)
        smtp.title = "Corregido"
        db.update("UPDATE notification_delivery SET next_attempt_at=now() WHERE reminder_id=?", id)
        await().atMost(6, TimeUnit.SECONDS).untilAsserted { assertEquals("SENT", state()) }
        assertEquals(2, smtp.calls.size)
        assertEquals(Attempt(id, email, "Corregido", false), smtp.calls.last())
        await().atMost(5, TimeUnit.SECONDS).untilAsserted {
            assertEquals(listOf(other, id), smtp.receipts.map { it.reminderId })
            assertEquals(2.0, registry.find("taskflow.notification.receipts").tag("result", "accepted").counter()?.count())
        }
        await().atMost(3, TimeUnit.SECONDS).untilAsserted {
            for (result in listOf("retry", "sent")) {
                assertEquals(1.0, registry.find("taskflow.notification.delivery").tag("result", result).counter()?.count())
            }
        }
        assertEquals(2L, registry.get("taskflow.notification.smtp").timers().sumOf { it.count() })
        assertFalse(registry.meters.any { meter -> meter.id.tags.any { it.value.contains(email) || it.value.contains(id.toString()) } })
    }
}
