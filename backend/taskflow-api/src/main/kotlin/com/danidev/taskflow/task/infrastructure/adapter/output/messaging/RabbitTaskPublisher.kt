package com.danidev.taskflow.task.infrastructure.adapter.output.messaging

import com.danidev.taskflow.task.api.event.*
import com.danidev.taskflow.task.application.port.output.TaskEventPublisher
import com.danidev.taskflow.transport.amqp.TaskTopology
import com.danidev.taskflow.transport.amqp.declareLocalTopology
import com.danidev.taskflow.transport.amqp.rabbitConnectionFactory
import com.danidev.taskflow.transport.telemetry.Telemetry
import com.danidev.taskflow.transport.tls.InternalTls
import com.rabbitmq.client.AMQP
import com.rabbitmq.client.Channel
import com.rabbitmq.client.Connection
import com.rabbitmq.client.ReturnCallback
import io.micrometer.core.instrument.MeterRegistry
import io.opentelemetry.api.trace.SpanKind
import jakarta.annotation.PreDestroy
import java.util.concurrent.atomic.AtomicBoolean
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Component
import tools.jackson.databind.json.JsonMapper

@Component
class RabbitTaskPublisher(
    @Value("\${taskflow.rabbit.host}") host: String,
    @Value("\${taskflow.rabbit.port}") port: Int,
    @Value("\${taskflow.rabbit.username}") username: String,
    @Value("\${taskflow.rabbit.password}") password: String,
    private val metrics: MeterRegistry,
    private val telemetry: Telemetry = Telemetry.disabled,
    tls: InternalTls,
) : TaskEventPublisher, AutoCloseable {
    private val log = LoggerFactory.getLogger(javaClass)
    private val json = JsonMapper()
    private val factory = rabbitConnectionFactory(host, port, username, password, tls)
    private var session: Session? = null
    private var failedAt: Long? = null
    private var closed = false

    // One outstanding mandatory publication per channel. RabbitMQ sends a return before its confirm.
    @Synchronized
    override fun publish(message: TaskMessage) =
        telemetry.span("taskflow.events.publish", SpanKind.PRODUCER, message.traceParent) {
            publishAndConfirm(message)
        }

    private fun publishAndConfirm(message: TaskMessage) {
        check(!closed)
        val body = encode(message)
        val properties = AMQP.BasicProperties.Builder()
            .messageId(message.id.toString()).contentType("application/json")
            .contentEncoding("UTF-8").deliveryMode(2)
            .apply { Telemetry.currentParent()?.let { headers(mapOf("traceparent" to it)) } }
            .build()
        // A broker outage must not impose a connection timeout for every row in the same batch.
        if (failedAt?.let { System.nanoTime() - it < 2_000_000_000L } == true) fail("failed")
        val returned = try {
            val active = channel()
            active.returned.set(false)
            active.channel.basicPublish(TaskTopology.EXCHANGE, TaskTopology.ROUTE, true, properties, body)
            check(active.channel.waitForConfirms(5_000))
            active.returned.get()
        } catch (failure: Exception) {
            if (failure is InterruptedException) Thread.currentThread().interrupt()
            log.warn("RabbitMQ publication unavailable ({})", failure.javaClass.simpleName)
            fail("failed")
        }
        if (returned) fail("returned")
        record("confirmed")
    }

    private fun fail(result: String): Nothing {
        if (session != null || failedAt == null) {
            disconnect()
            failedAt = System.nanoTime()
        }
        record(result)
        throw IllegalStateException("RabbitMQ did not confirm a routed task event")
    }

    private fun record(result: String) {
        Telemetry.result(result)
        metrics.counter("taskflow.rabbit.publish", "result", result).increment()
    }

    private fun channel(): Session {
        session?.takeIf { it.channel.isOpen }?.let { return it }
        disconnect()
        failedAt = null
        val connection = factory.newConnection("taskflow-api")
        try {
            val channel = connection.createChannel()
            factory.declareLocalTopology(channel)
            channel.confirmSelect()
            val active = Session(connection, channel)
            channel.addReturnListener(ReturnCallback { active.returned.set(true) })
            session = active
            return active
        } catch (failure: Exception) {
            connection.abort(500)
            throw failure
        }
    }

    private fun encode(message: TaskMessage): ByteArray {
        require(message.schemaVersion == 1 && message.sequence > 0)
        val node = json.createObjectNode()
            .put("id", message.id.toString())
            .put("sequence", message.sequence)
            .put("occurredAt", message.occurredAt.toString())
            .put("schemaVersion", message.schemaVersion)
            .put("taskId", message.event.taskId.toString())
        when (val event = message.event) {
            is ReminderScheduled -> node.put("type", "REMINDER_SCHEDULED")
                .put("reminderId", event.reminderId.toString()).put("dueAt", event.dueAt.toString())
            is ReminderCancelled -> node.put("type", "REMINDER_CANCELLED").put("reminderId", event.reminderId.toString())
            is TaskCompleted -> node.put("type", "TASK_COMPLETED")
        }
        return json.writeValueAsBytes(node)
    }

    @PreDestroy
    @Synchronized
    override fun close() {
        closed = true
        disconnect()
    }

    private fun disconnect() {
        session?.connection?.abort(500)
        session = null
    }

    private class Session(val connection: Connection, val channel: Channel) {
        val returned = AtomicBoolean()
    }
}
