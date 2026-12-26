package com.danidev.taskflow.integration

import com.danidev.taskflow.notification.application.DispatchReminders
import com.danidev.taskflow.notification.infrastructure.adapter.output.metrics.MicrometerDeliveryMetrics
import io.micrometer.core.instrument.simple.SimpleMeterRegistry
import java.time.Clock
import com.danidev.taskflow.testing.TraceRecorder
import com.danidev.taskflow.transport.telemetry.Telemetry
import io.opentelemetry.api.trace.SpanKind
import com.danidev.taskflow.notification.application.ReceiptOutcome
import com.danidev.taskflow.notification.application.PublishReceipts
import com.danidev.taskflow.notification.application.port.output.*
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.transaction.support.TransactionSynchronizationManager
import java.sql.Timestamp
import java.time.Duration

class ReceiptOutboxTest : NotificationFixture() {
    @Autowired private lateinit var outbox: ReceiptOutbox

    @Test
    fun `a rescheduled delivery follows the latest event across workers and the receipt retains the dispatch parent`() {
        TraceRecorder().use { recorder ->
            val telemetry = recorder.telemetry
            telemetry.span("old", SpanKind.CONSUMER) { consumer.accept(scheduled) }
            telemetry.span("new", SpanKind.CONSUMER) { consumer.accept(message(scheduled.event, 3)) }
            telemetry.span("late", SpanKind.CONSUMER) { consumer.accept(message(scheduled.event, 2)) }
            val metrics = MicrometerDeliveryMetrics(SimpleMeterRegistry(), telemetry)
            val dispatch = DispatchReminders(
                queue, current, { _, _, _ -> telemetry.span("smtp", SpanKind.CLIENT) { MailOutcome.ACCEPTED } },
                metrics, Clock.systemUTC(),
            )
            dispatch.execute()
            assertNull(Telemetry.currentParent())
            val pending = requireNotNull(outbox.claim())
            val newest = recorder.spans.single { it.name == "new" }
            val send = recorder.spans.single { it.name == "taskflow.reminders.dispatch" }
            val smtp = recorder.spans.single { it.name == "smtp" }
            assertEquals(newest.spanId, send.parentSpanId)
            assertEquals(newest.traceId, smtp.traceId)
            assertEquals(send.spanId, smtp.parentSpanId)
            assertEquals("00-${send.traceId}-${send.spanId}-01", pending.receipt.traceParent)
            available()
            assertEquals(pending.receipt, requireNotNull(outbox.claim()).receipt)
        }
    }

    @Test
    fun `an API outage retries only the durable receipt even after a lost acknowledgement`() {
        fun acceptance() = db.queryForObject(
            "SELECT smtp_accepted_at FROM notification_delivery WHERE reminder_id=?", Timestamp::class.java, reminder,
        )
        consumer.accept(scheduled)
        worker().execute()
        val smtpTime = acceptance()
        assertNotNull(smtpTime)
        val original = requireNotNull(outbox.claim())
        assertNull(outbox.claim())
        available()
        val replay = requireNotNull(outbox.claim())
        assertEquals(original.receipt, replay.receipt)
        assertNotEquals(original.token, replay.token)
        assertFalse(outbox.acknowledge(original))
        assertFalse(outbox.fail(original, null))
        assertTrue(outbox.fail(replay, Duration.ofSeconds(10)))
        assertNull(outbox.claim())
        assertEquals("SENT", receipt())
        available()
        val relay = PublishReceipts(outbox) {
            assertEquals(original.receipt, it)
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive())
            ReceiptOutcome.ACCEPTED
        }
        relay.execute {}
        worker().execute()
        assertNull(receipt())
        assertNull(outbox.claim())
        assertEquals(1, calls.get())
        assertEquals(smtpTime, acceptance())
    }

    @Test
    fun `persistent HTTP rejections are held for review and never send another message`() {
        consumer.accept(scheduled)
        worker().execute()
        val outcomes = mutableListOf<ReceiptOutcome>()
        val failed = PublishReceipts(outbox) { ReceiptOutcome.REJECTED }
        failed.execute { outcomes.add(it) }
        available()
        failed.execute { outcomes.add(it) }
        worker().execute()
        assertEquals(1, calls.get())
        assertEquals(listOf(ReceiptOutcome.REJECTED), outcomes)
        assertEquals("SENT", receipt())
        assertEquals(1, db.queryForObject("SELECT count(*) FROM notification_receipt_outbox WHERE failed_at IS NOT NULL", Int::class.java))
    }

    @Test
    fun `a disconnected relay backs off without dropping the result`() {
        response = MailOutcome.UNKNOWN
        consumer.accept(scheduled)
        worker().execute()
        val relay = PublishReceipts(outbox) { ReceiptOutcome.RETRY }
        repeat(7) {
            available()
            relay.execute {}
        }
        assertEquals("FAILED", receipt())
        assertEquals("UNKNOWN", state())
        assertEquals(1, calls.get())
        assertEquals(true, db.queryForObject(
            """SELECT attempts=7 AND available_at BETWEEN now()+interval '539 seconds' AND now()+interval '10 minutes'
               AND failed_at IS NULL FROM notification_receipt_outbox""", Boolean::class.java,
        ))
    }

    private fun available() = db.update("UPDATE notification_receipt_outbox SET available_at=now()")
}
