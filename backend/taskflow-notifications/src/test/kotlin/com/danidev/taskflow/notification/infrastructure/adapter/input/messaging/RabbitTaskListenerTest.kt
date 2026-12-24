package com.danidev.taskflow.notification.infrastructure.adapter.input.messaging

import com.danidev.taskflow.notification.application.ScheduleNotifications
import com.danidev.taskflow.notification.application.port.output.NotificationSchedule
import com.danidev.taskflow.notification.domain.TaskMessage
import com.danidev.taskflow.testing.RabbitBroker
import com.danidev.taskflow.testing.TraceRecorder
import com.danidev.taskflow.transport.telemetry.Telemetry
import com.danidev.taskflow.transport.tls.InternalTls
import com.rabbitmq.client.Channel
import com.rabbitmq.client.MessageProperties
import io.micrometer.core.instrument.simple.SimpleMeterRegistry
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.trace.SpanKind
import org.awaitility.Awaitility.await
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import java.net.InetAddress
import java.net.ServerSocket
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

class RabbitTaskListenerTest {
    private val metrics = SimpleMeterRegistry()
    private val queue = "taskflow.notifications"
    private val store = Store()
    private val traceParent = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
    private val result = AttributeKey.stringKey("taskflow.result")

    @Test
    fun `an unreachable broker does not prevent service startup`() {
        val port = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { it.localPort }
        RabbitTaskListener("127.0.0.1", port, "tester", "secret", metrics, ScheduleNotifications(store), tls = InternalTls("")).use {
            it.connect()
            assertEquals(0.0, connected())
        }
    }

    @Test
    fun `the listener acknowledges only committed projections retries rollback and dead letters invalid or exhausted messages`() = TraceRecorder().use { recorder ->
        RabbitBroker().use { rabbit ->
            rabbit.start()
            val listener = RabbitTaskListener(rabbit.host, rabbit.port, rabbit.username, rabbit.password,
                metrics, ScheduleNotifications(store), recorder.telemetry, InternalTls(""))
            rabbit.client().use { client ->
                client.createChannel().use { channel ->
                    listener.use {
                        it.connect()
                        it.connect()
                        assertEquals(1.0, connected())
                        assertEquals(1, channel.queueDeclarePassive(queue).consumerCount)
                        exercise(channel)
                        verifyTraces(recorder)
                        verifyRedelivery(channel, listener, recorder)
                        channel.queueDelete(queue)
                        await().atMost(8, TimeUnit.SECONDS).until { connected() == 0.0 }
                        it.connect()
                        assertEquals(1, channel.queueDeclarePassive(queue).consumerCount)
                    }
                    await().atMost(5, TimeUnit.SECONDS).until {
                        connected() == 0.0 && channel.queueDeclarePassive(queue).consumerCount == 0
                    }
                }
            }
        }
    }

    private fun connected() = metrics.get("taskflow.rabbit.connected").gauge().value()

    private fun verifyTraces(recorder: TraceRecorder) {
        await().atMost(2, TimeUnit.SECONDS).until { recorder.spans.size == 5 }
        val spans = recorder.spans
        assertTrue(spans.all { it.name == "taskflow.events.consume" && it.kind == SpanKind.CONSUMER })
        assertEquals("4bf92f3577b34da6a3ce929d0e0e4736", spans.first().traceId)
        assertEquals("00f067aa0ba902b7", spans.first().parentSpanId)
        assertTrue(spans.drop(1).all { !it.parentSpanContext.isValid })
        assertEquals(5, spans.map { it.traceId }.distinct().size)
        assertEquals(listOf("ack", "exhausted", "invalid", "ack", "ack"), spans.map { it.attributes[result] })
        // The in-process retries and the successful commit all run inside their delivery's span.
        assertEquals(listOf(0, 0, 0, 1, 1, 1, 3, 4).map { index ->
            "00-${spans[index].traceId}-${spans[index].spanId}-01"
        }, store.attemptParents.toList())
    }

    private fun verifyRedelivery(channel: Channel, listener: RabbitTaskListener, recorder: TraceRecorder) {
        val before = recorder.spans.size
        val properties = MessageProperties.PERSISTENT_TEXT_PLAIN.builder().headers(mapOf("traceparent" to traceParent)).build()
        channel.basicPublish("taskflow.tasks", "task.v1", properties, message(store.interrupted, 6).toByteArray())
        channel.waitForConfirmsOrDie(5_000)
        await().atMost(5, TimeUnit.SECONDS).until { connected() == 0.0 && recorder.spans.size == before + 1 }
        listener.connect()
        await().atMost(8, TimeUnit.SECONDS).until { recorder.spans.size == before + 2 }
        val attempts = recorder.spans.drop(before)
        assertEquals(listOf("interrupted", "ack"), attempts.map { it.attributes[result] })
        assertTrue(attempts.all { it.traceId == "4bf92f3577b34da6a3ce929d0e0e4736" && it.parentSpanId == "00f067aa0ba902b7" })
        assertNotEquals(attempts.first().spanId, attempts.last().spanId)
        assertEquals(1, store.committed.count { it == store.interrupted })
    }

    private fun message(id: UUID, seq: Int) =
        """{"type":"TASK_COMPLETED","schemaVersion":1,"id":"$id","sequence":$seq,
           "occurredAt":"2030-01-01T00:00:00Z","taskId":"${UUID.randomUUID()}"}"""

    private fun exercise(channel: Channel) {
        val broken = message(store.broken, 2)
        val invalid = message(UUID.randomUUID(), 3).replace("TASK_COMPLETED", "UNSUPPORTED")
        val oversized = UUID.randomUUID()
        val wrongType = UUID.randomUUID()
        val batch = listOf(
            message(store.flaky, 1) to traceParent,
            broken to "x".repeat(55),
            invalid to null,
            message(oversized, 4) to traceParent + "x".repeat(8192),
            message(wrongType, 5) to 42,
        )
        try {
            channel.confirmSelect()
            for ((wire, parent) in batch) {
                val properties = MessageProperties.PERSISTENT_TEXT_PLAIN.builder()
                if (parent != null) properties.headers(mapOf("traceparent" to parent))
                channel.basicPublish("taskflow.tasks", "task.v1", properties.build(), wire.toByteArray())
            }
            channel.waitForConfirmsOrDie(5_000)
            assertTrue(store.entered.await(5, TimeUnit.SECONDS))
            // With prefetch one the other messages have to remain ready until the first commit.
            assertEquals(batch.size - 1, channel.queueDeclarePassive(queue).messageCount)
            assertTrue(store.committed.isEmpty())
        } finally {
            store.release.countDown()
        }
        await().atMost(15, TimeUnit.SECONDS).until {
            store.committed.size == 3 && channel.queueDeclarePassive("$queue.dead").messageCount == 2
        }
        assertEquals(listOf(store.flaky, oversized, wrongType), store.committed.toList())
        assertEquals(3, store.flakyAttempts.get())
        assertEquals(3, store.brokenAttempts.get())
        assertEquals(setOf(broken, invalid), List(2) {
            requireNotNull(channel.basicGet("$queue.dead", true)).body.decodeToString()
        }.toSet())
        await().atMost(2, TimeUnit.SECONDS).untilAsserted {
            val results = mapOf("ack" to 3, "retry" to 4, "invalid" to 1, "exhausted" to 1)
            for ((result, count) in results) {
                assertEquals(count.toDouble(), metrics.get("taskflow.rabbit.consume").tag("result", result).counter().count())
            }
        }
    }

    private class Store : NotificationSchedule {
        val flaky = UUID.randomUUID()
        val broken = UUID.randomUUID()
        val interrupted = UUID.randomUUID()
        private val interruptionAttempts = AtomicInteger()
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val committed = ConcurrentLinkedQueue<UUID>()
        val attemptParents = ConcurrentLinkedQueue<String>()
        val flakyAttempts = AtomicInteger()
        val brokenAttempts = AtomicInteger()

        override fun once(message: TaskMessage, apply: () -> Unit) {
            attemptParents.add(Telemetry.currentParent().orEmpty())
            if (message.id == interrupted && interruptionAttempts.incrementAndGet() == 1) throw InterruptedException()
            if (message.id == flaky && flakyAttempts.incrementAndGet() < 3) error("Rollback")
            if (message.id == broken) {
                brokenAttempts.incrementAndGet()
                error("Unavailable")
            }
            apply()
            entered.countDown()
            check(release.await(10, TimeUnit.SECONDS))
            committed.add(message.id)
        }

        override fun schedule(taskId: UUID, reminderId: UUID, dueAt: Instant, sequence: Long) = error("Unexpected schedule")
        override fun cancel(reminderId: UUID) = error("Unexpected cancellation")
        override fun complete(taskId: UUID) = Unit
    }
}
