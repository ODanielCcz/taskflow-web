package com.danidev.taskflow.notification.infrastructure.adapter.input.messaging

import com.danidev.taskflow.notification.application.ScheduleNotifications
import com.danidev.taskflow.notification.domain.TaskMessage
import com.danidev.taskflow.transport.amqp.TaskTopology
import com.danidev.taskflow.transport.amqp.declareLocalTopology
import com.danidev.taskflow.transport.amqp.rabbitConnectionFactory
import com.danidev.taskflow.transport.telemetry.Telemetry
import com.danidev.taskflow.transport.tls.InternalTls
import com.rabbitmq.client.*
import io.micrometer.core.instrument.MeterRegistry
import io.opentelemetry.api.trace.SpanKind
import jakarta.annotation.PreDestroy
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component

@Component
@ConditionalOnProperty(name = ["taskflow.events.enabled"], havingValue = "true", matchIfMissing = true)
class RabbitTaskListener(
    @Value("\${taskflow.rabbit.host}") host: String,
    @Value("\${taskflow.rabbit.port}") port: Int,
    @Value("\${taskflow.rabbit.username}") username: String,
    @Value("\${taskflow.rabbit.password}") password: String,
    private val metrics: MeterRegistry,
    private val schedule: ScheduleNotifications,
    private val telemetry: Telemetry = Telemetry.disabled,
    tls: InternalTls,
) : AutoCloseable {
    private val log = LoggerFactory.getLogger(javaClass)
    private val factory = rabbitConnectionFactory(host, port, username, password, tls)
    @Volatile private var current: Subscription? = null
    private var closed = false
    private var unavailable = false

    init {
        metrics.gauge("taskflow.rabbit.connected", this) { if (it.current?.active() == true) 1.0 else 0.0 }
    }

    // The same lifecycle handles initial downtime, channel shutdown and broker-side cancellation.
    @Scheduled(fixedDelay = 3_000)
    @Synchronized
    fun connect() {
        if (closed || current?.active() == true) return
        disconnect()
        try {
            val connection = factory.newConnection("taskflow-notifications")
            try {
                val channel = connection.createChannel()
                factory.declareLocalTopology(channel)
                val subscription = Subscription(connection, channel)
                channel.basicQos(1)
                channel.basicConsume(
                    TaskTopology.QUEUE, false,
                    DeliverCallback { _, delivery -> receive(subscription, delivery) },
                    CancelCallback { subscription.cancelled = true },
                )
                current = subscription
                unavailable = false
            } catch (failure: Exception) {
                connection.abort(500)
                throw failure
            }
        } catch (failure: Exception) {
            if (failure is InterruptedException) Thread.currentThread().interrupt()
            if (!unavailable) log.warn("RabbitMQ subscription unavailable ({})", failure.javaClass.simpleName)
            unavailable = true
        }
    }

    private fun receive(subscription: Subscription, delivery: Delivery) {
        // Check the wire length before decoding an AMQP long string. Telemetry validates W3C v00.
        val parent = when (val value = delivery.properties.headers?.get("traceparent")) {
            is String -> value.takeIf { it.length == 55 }
            is LongString -> value.takeIf { it.length() == 55L }?.toString()
            else -> null
        }
        telemetry.span("taskflow.events.consume", SpanKind.CONSUMER, parent) {
            consume(subscription, delivery)
        }
    }

    private fun consume(subscription: Subscription, delivery: Delivery) {
        try {
            val message = TaskEventJson.decode(delivery.body)
            val outcome = if (message == null) "invalid" else project(subscription, message)
            if (!subscription.active()) return Telemetry.result("interrupted")
            val tag = delivery.envelope.deliveryTag
            if (outcome == "ack") {
                subscription.channel.basicAck(tag, false)
            } else {
                subscription.channel.basicReject(tag, false)
            }
            record(outcome)
            Telemetry.result(outcome)
        } catch (failure: Exception) {
            // Leave the message unacknowledged. Replacing this channel causes a broker redelivery.
            subscription.cancelled = true
            Telemetry.result("interrupted")
            if (failure is InterruptedException) Thread.currentThread().interrupt()
            log.warn("RabbitMQ delivery interrupted ({})", failure.javaClass.simpleName)
        }
    }

    private fun project(subscription: Subscription, message: TaskMessage): String {
        // Hold one unacknowledged message during the short backoff. Never loop on immediate requeue.
        val delays = longArrayOf(250, 1_000)
        for (attempt in 0..delays.size) {
            if (!subscription.active()) break
            try {
                schedule.accept(message)
                return "ack"
            } catch (_: RuntimeException) {
                if (attempt == delays.size) return "exhausted"
                record("retry")
                Thread.sleep(delays[attempt])
            }
        }
        return "interrupted"
    }

    private fun record(result: String) {
        metrics.counter("taskflow.rabbit.consume", "result", result).increment()
    }

    @PreDestroy
    @Synchronized
    override fun close() {
        closed = true
        disconnect()
    }

    private fun disconnect() {
        current?.let {
            it.cancelled = true
            it.connection.abort(500)
        }
        current = null
    }

    private class Subscription(val connection: Connection, val channel: Channel) {
        @Volatile var cancelled = false
        fun active() = !cancelled && channel.isOpen && connection.isOpen
    }
}
