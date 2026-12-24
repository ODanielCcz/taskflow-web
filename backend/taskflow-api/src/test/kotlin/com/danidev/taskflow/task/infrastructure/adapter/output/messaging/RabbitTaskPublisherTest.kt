package com.danidev.taskflow.task.infrastructure.adapter.output.messaging

import com.danidev.taskflow.task.api.event.*
import com.danidev.taskflow.testing.RabbitBroker
import com.danidev.taskflow.testing.TraceRecorder
import com.danidev.taskflow.transport.tls.InternalTls
import io.micrometer.core.instrument.simple.SimpleMeterRegistry
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.trace.SpanKind
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import tools.jackson.databind.json.JsonMapper
import java.net.InetAddress
import java.net.ServerSocket
import java.time.Instant
import java.util.UUID

class RabbitTaskPublisherTest {
    private val id = UUID.randomUUID()
    private val task = UUID.randomUUID()
    private val reminder = UUID.randomUUID()
    private val occurred = Instant.parse("2030-05-23T10:30:00.123456Z")
    private val due = Instant.parse("2030-05-23T11:00:00Z")
    private val metrics = SimpleMeterRegistry()
    private val recorder = TraceRecorder()
    private val result = AttributeKey.stringKey("taskflow.result")
    private val traceParent = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"

    @AfterEach
    fun close() = recorder.close()

    @Test
    fun `startup is lazy and a disconnected broker signals failure to the outbox`() {
        val port = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { it.localPort }
        val message = TaskMessage(id, occurred, TaskCompleted(task), 1, 9)
        RabbitTaskPublisher("127.0.0.1", port, "tester", "secret", metrics, recorder.telemetry, InternalTls("")).use { publisher ->
            repeat(2) { assertThrows<IllegalStateException> { publisher.publish(message) } }
        }
        assertEquals(2.0, metrics.get("taskflow.rabbit.publish").tag("result", "failed").counter().count())
        assertEquals(listOf("failed", "failed"), recorder.spans.map { it.attributes[result] })
    }

    @Test
    fun `publishing without a listener persists the exact v1 facts and a missing route fails even with a confirm`() {
        RabbitBroker().use { rabbit ->
            rabbit.start()
            val json = JsonMapper()
            val queue = "taskflow.notifications"
            RabbitTaskPublisher(rabbit.host, rabbit.port, rabbit.username, rabbit.password,
                metrics, recorder.telemetry, InternalTls("")).use { publisher ->
                val scheduled = TaskMessage(id, occurred, ReminderScheduled(task, reminder, due), 1, Long.MAX_VALUE, traceParent)
                val cancelled = TaskMessage(UUID.randomUUID(), occurred, ReminderCancelled(task, reminder), 1, 27)
                val completed = TaskMessage(UUID.randomUUID(), occurred, TaskCompleted(task), 1, 28)
                val cases = listOf(
                    scheduled to """"type":"REMINDER_SCHEDULED","reminderId":"$reminder","dueAt":"$due"""",
                    cancelled to """"type":"REMINDER_CANCELLED","reminderId":"$reminder"""",
                    completed to """"type":"TASK_COMPLETED"""",
                )
                for ((message, _) in cases) publisher.publish(message)
                val spans = recorder.spans
                assertEquals(3, spans.size)
                assertTrue(spans.all { it.name == "taskflow.events.publish" && it.kind == SpanKind.PRODUCER })
                assertEquals("4bf92f3577b34da6a3ce929d0e0e4736", spans.first().traceId)
                assertEquals("00f067aa0ba902b7", spans.first().parentSpanId)
                assertTrue(spans.drop(1).all { !it.parentSpanContext.isValid })
                rabbit.client().use { client ->
                    client.createChannel().use { channel ->
                        assertEquals(0, channel.queueDeclarePassive("$queue.dead").messageCount)
                        for ((index, case) in cases.withIndex()) {
                            val (message, fields) = case
                            val received = requireNotNull(channel.basicGet(queue, true))
                            assertEquals("taskflow.tasks", received.envelope.exchange)
                            assertEquals("task.v1", received.envelope.routingKey)
                            assertEquals("application/json", received.props.contentType)
                            assertEquals(2, received.props.deliveryMode)
                            assertEquals(message.id.toString(), received.props.messageId)
                            val span = spans[index]
                            assertEquals(mapOf("traceparent" to "00-${span.traceId}-${span.spanId}-01"),
                                received.props.headers.orEmpty().mapValues { it.value.toString() })
                            val expected = """{"id":"${message.id}","sequence":${message.sequence},"occurredAt":"$occurred",
                                "schemaVersion":1,"taskId":"$task",$fields}"""
                            assertEquals(json.readTree(expected), json.readTree(received.body))
                        }
                        assertNull(channel.basicGet(queue, true))
                        RabbitTaskPublisher(rabbit.host, rabbit.port, rabbit.username, rabbit.password,
                            SimpleMeterRegistry(), tls = InternalTls("")).use {
                            it.publish(scheduled)
                        }
                        assertTrue(requireNotNull(channel.basicGet(queue, true)).props.headers.isNullOrEmpty())
                        val unsampled = traceParent.dropLast(1) + "0"
                        publisher.publish(scheduled.copy(traceParent = unsampled))
                        val forwarded = requireNotNull(channel.basicGet(queue, true)).props.headers["traceparent"].toString()
                        assertTrue(forwarded.matches(Regex("00-4bf92f3577b34da6a3ce929d0e0e4736-[0-9a-f]{16}-00")))
                        assertNotEquals(unsampled, forwarded)
                        channel.queueUnbind(queue, "taskflow.tasks", "task.v1")
                        assertThrows<IllegalStateException> { publisher.publish(completed) }
                        assertNull(channel.basicGet(queue, true))
                    }
                }
            }
            assertEquals(4.0, metrics.get("taskflow.rabbit.publish").tag("result", "confirmed").counter().count())
            assertEquals(1.0, metrics.get("taskflow.rabbit.publish").tag("result", "returned").counter().count())
            assertEquals(listOf("confirmed", "confirmed", "confirmed", "returned"), recorder.spans.map { it.attributes[result] })
            val exported = recorder.spans.toString() + recorder.logs.toString()
            assertTrue(listOf(id.toString(), task.toString(), reminder.toString(), rabbit.password).none { exported.contains(it) })
        }
    }
}
