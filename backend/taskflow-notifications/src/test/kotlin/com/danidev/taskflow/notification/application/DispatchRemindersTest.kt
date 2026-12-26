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
    private val holds = mutableListOf<DeliveryHold>()
    private val results = mutableListOf<DeliveryDecision>()
    private val acceptanceTimes = mutableListOf<Instant?>()
    private val ready = ArrayDeque<Reservation>()
    private var outcome = MailOutcome.ACCEPTED
    private var eligible = true
    private val unavailable = mutableSetOf<UUID>()
    private var owned = true
    private var disconnected = false

    private fun reservation(number: Int = 1, dueAt: Instant = now) =
        Reservation(UUID.randomUUID(), UUID.randomUUID(), number, dueAt, UUID.randomUUID(), UUID.randomUUID())

    private val queue = object : DeliveryQueue {
        override fun recover() = emptyMap<DeliveryState, Int>()
        override fun claim() = ready.removeFirstOrNull()?.let { DeliveryClaim(it) }
        override fun begin(reservation: Reservation) = owned
        override fun withhold(reservation: Reservation, decision: DeliveryHold): DeliveryState {
            holds.add(decision)
            return decision.result
        }

        override fun finish(reservation: Reservation, decision: DeliveryDecision, smtpAcceptedAt: Instant?): Boolean {
            results.add(decision)
            acceptanceTimes.add(smtpAcceptedAt)
            return owned
        }
    }
    private val metrics = object : DeliveryMetrics {
        override fun result(state: DeliveryState, count: Int) = Unit
        override fun duration(result: MailOutcome, nanos: Long) = Unit
    }
    private val dispatch = DispatchReminders(
        queue,
        { item ->
            when {
                item.id in unavailable -> Authorization.Unavailable
                eligible -> Authorization.Ready("ana@example.org", "Riego")
                else -> Authorization.Stop
            }
        },
        { id, _, _ ->
            deliveries.add(id)
            if (disconnected) error("Unexpected SMTP failure")
            outcome
        },
        metrics,
        Clock.fixed(now, ZoneOffset.UTC),
    )

    @Test
    fun `the use case distinguishes a late first consent from a withdrawal and an outage`() {
        val outage = reservation(2)
        unavailable.add(outage.id)
        ready.addAll(listOf(reservation(), reservation(2), outage))
        val worker = DispatchReminders(
            queue, { if (it.id in unavailable) Authorization.Unavailable else Authorization.Defer },
            { _, _, _ -> error("no delivery was authorized") }, metrics, Clock.fixed(now, ZoneOffset.UTC),
        )
        worker.execute()
        assertEquals(listOf(DeliveryHold.WAIT_FOR_PERMISSION, DeliveryHold.PERMISSION_WITHDRAWN, DeliveryHold.UNAVAILABLE), holds)
        assertEquals(listOf(60L, null, 5L), holds.map { it.retryAfter?.seconds })
    }

    @Test
    fun `one blocked authorization does not stall the next delivery but an outage stops the batch`() {
        ready.addAll(pending.take(9))
        unavailable.addAll(listOf(0, 1, 3, 4, 6, 7, 8).map { pending[it].id })
        dispatch.execute()
        assertEquals(listOf(pending[2].id, pending[5].id), deliveries)
        assertTrue(ready.isEmpty())
        ready.addAll(pending.take(8))
        unavailable.addAll(pending.map { it.id })
        dispatch.execute()
        assertEquals(5, ready.size)
    }

    @Test
    fun `each batch stops at fifty and the next run drains only remaining reminders`() {
        ready.addAll(pending)
        dispatch.execute()
        assertEquals(pending.take(50).map { it.id }, deliveries)
        dispatch.execute()
        dispatch.execute()
        assertEquals(pending.map { it.id }, deliveries)
        assertTrue(results.all { it.state == DeliveryState.SENT })
        assertEquals(List(pending.size) { now }, acceptanceTimes)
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
        assertEquals(listOf(null, null, null, null), acceptanceTimes)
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
        assertEquals(listOf(null, null, null), acceptanceTimes)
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
