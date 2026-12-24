package com.danidev.taskflow.notification.application

import com.danidev.taskflow.notification.application.port.output.*
import com.danidev.taskflow.notification.domain.*
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID

class DispatchRemindersTest {
    private val now = Instant.parse("2026-12-24T00:10:00Z")
    private val pending = List(51) { reservation() }
    private val deliveries = mutableListOf<UUID>()
    private val results = mutableListOf<DeliveryDecision>()
    private val ready = ArrayDeque<Reservation>()
    private var outcome = MailOutcome.ACCEPTED
    private var eligible = true
    private var owned = true
    private var disconnected = false

    private fun reservation(number: Int = 1, dueAt: Instant = now) =
        Reservation(UUID.randomUUID(), UUID.randomUUID(), number, dueAt)

    private val queue = object : DeliveryQueue {
        override fun recover() = emptyMap<DeliveryState, Int>()
        override fun claim() = ready.removeFirstOrNull()
        override fun begin(reservation: Reservation, current: CurrentReminder): StartDelivery {
            if (!owned) return StartDelivery.Withheld(DeliveryState.STALE)
            val content = current.lookup(reservation.id)
            if (content != null) return StartDelivery.Ready(content)
            return StartDelivery.Withheld(DeliveryState.SKIPPED)
        }

        override fun finish(reservation: Reservation, decision: DeliveryDecision): Boolean {
            results.add(decision)
            return owned
        }
    }
    private val metrics = object : DeliveryMetrics {
        override fun result(state: DeliveryState, count: Int) = Unit
        override fun duration(result: MailOutcome, nanos: Long) = Unit
    }
    private val dispatch = DispatchReminders(
        queue,
        { if (eligible) ReminderContent("ana@example.org", "Riego") else null },
        { id, _, _ ->
            deliveries.add(id)
            if (disconnected) error("Unexpected SMTP failure")
            outcome
        },
        metrics,
        Clock.fixed(now, ZoneOffset.UTC),
    )

    @Test
    fun `each batch stops at fifty and the next run drains only remaining reminders`() {
        ready.addAll(pending)
        dispatch.execute()
        assertEquals(pending.take(50).map { it.id }, deliveries)
        dispatch.execute()
        dispatch.execute()
        assertEquals(pending.map { it.id }, deliveries)
        assertTrue(results.all { it.state == DeliveryState.SENT })
    }

    @Test
    fun `a retry never crosses the delivery window or the attempt limit`() {
        outcome = MailOutcome.RETRYABLE
        ready.addAll(listOf(reservation(), reservation(2), reservation(3), reservation(1, now.minusSeconds(885))))
        dispatch.execute()
        assertEquals(listOf(
            DeliveryDecision.retry(Duration.ofSeconds(30)), DeliveryDecision.retry(Duration.ofMinutes(2)),
            DeliveryDecision.FAILED, DeliveryDecision.FAILED,
        ), results)
    }

    @Test
    fun `rejection uncertainty and unexpected transport errors are terminal`() {
        for (result in listOf(MailOutcome.REJECTED, MailOutcome.UNKNOWN, MailOutcome.ACCEPTED)) {
            outcome = result
            disconnected = result == MailOutcome.ACCEPTED
            ready.add(reservation())
            dispatch.execute()
        }
        assertEquals(listOf(DeliveryDecision.FAILED, DeliveryDecision.UNKNOWN, DeliveryDecision.UNKNOWN), results)
    }

    @Test
    fun `withdrawn consent and obsolete reservations cannot send`() {
        eligible = false
        ready.add(reservation())
        dispatch.execute()
        eligible = true
        owned = false
        ready.add(reservation())
        dispatch.execute()
        assertTrue(results.isEmpty())
        assertTrue(deliveries.isEmpty())
    }

    @Test
    fun `a run stops after five hundred checks even if no attempt was authorized`() {
        ready.addAll(List(501) { reservation() })
        eligible = false
        dispatch.execute()
        assertEquals(1, ready.size)
        assertTrue(deliveries.isEmpty())
        eligible = true
        dispatch.execute()
        assertEquals(1, deliveries.size)
    }
}
