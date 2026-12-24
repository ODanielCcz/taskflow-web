package com.danidev.taskflow.task.infrastructure.adapter.output.messaging

import com.danidev.taskflow.task.api.event.*
import com.danidev.taskflow.testing.RabbitBroker
import io.micrometer.core.instrument.simple.SimpleMeterRegistry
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

    @Test
    fun `startup is lazy and a disconnected broker signals failure to the outbox`() {
        val port = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { it.localPort }
        val message = TaskMessage(id, occurred, TaskCompleted(task), 1, 9)
        RabbitTaskPublisher("127.0.0.1", port, "tester", "secret", metrics).use { publisher ->
            repeat(2) { assertThrows<IllegalStateException> { publisher.publish(message) } }
        }
        assertEquals(2.0, metrics.get("taskflow.rabbit.publish").tag("result", "failed").counter().count())
    }

    @Test
    fun `publishing without a listener persists the exact v1 facts and a missing route fails even with a confirm`() {
        RabbitBroker().use { rabbit ->
            rabbit.start()
            val json = JsonMapper()
            val queue = "taskflow.notifications"
            RabbitTaskPublisher(rabbit.host, rabbit.port, rabbit.username, rabbit.password, metrics).use { publisher ->
                val scheduled = TaskMessage(id, occurred, ReminderScheduled(task, reminder, due), 1, Long.MAX_VALUE)
                val cancelled = TaskMessage(UUID.randomUUID(), occurred, ReminderCancelled(task, reminder), 1, 27)
                val completed = TaskMessage(UUID.randomUUID(), occurred, TaskCompleted(task), 1, 28)
                val cases = listOf(
                    scheduled to """"type":"REMINDER_SCHEDULED","reminderId":"$reminder","dueAt":"$due"""",
                    cancelled to """"type":"REMINDER_CANCELLED","reminderId":"$reminder"""",
                    completed to """"type":"TASK_COMPLETED"""",
                )
                for ((message, _) in cases) publisher.publish(message)
                rabbit.client().use { client ->
                    client.createChannel().use { channel ->
                        assertEquals(0, channel.queueDeclarePassive("$queue.dead").messageCount)
                        for ((message, fields) in cases) {
                            val received = requireNotNull(channel.basicGet(queue, true))
                            assertEquals("taskflow.tasks", received.envelope.exchange)
                            assertEquals("task.v1", received.envelope.routingKey)
                            assertEquals("application/json", received.props.contentType)
                            assertEquals(2, received.props.deliveryMode)
                            assertEquals(message.id.toString(), received.props.messageId)
                            val expected = """{"id":"${message.id}","sequence":${message.sequence},"occurredAt":"$occurred",
                                "schemaVersion":1,"taskId":"$task",$fields}"""
                            assertEquals(json.readTree(expected), json.readTree(received.body))
                        }
                        assertNull(channel.basicGet(queue, true))
                        channel.queueUnbind(queue, "taskflow.tasks", "task.v1")
                        assertThrows<IllegalStateException> { publisher.publish(completed) }
                        assertNull(channel.basicGet(queue, true))
                    }
                }
            }
            assertEquals(3.0, metrics.get("taskflow.rabbit.publish").tag("result", "confirmed").counter().count())
            assertEquals(1.0, metrics.get("taskflow.rabbit.publish").tag("result", "returned").counter().count())
        }
    }
}
