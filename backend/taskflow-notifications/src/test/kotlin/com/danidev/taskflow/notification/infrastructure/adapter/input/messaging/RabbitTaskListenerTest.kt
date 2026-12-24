package com.danidev.taskflow.notification.infrastructure.adapter.input.messaging

import com.danidev.taskflow.notification.application.ScheduleNotifications
import com.danidev.taskflow.notification.application.port.output.NotificationSchedule
import com.danidev.taskflow.notification.domain.TaskMessage
import com.rabbitmq.client.Channel
import com.danidev.taskflow.testing.RabbitBroker
import com.rabbitmq.client.MessageProperties
import io.micrometer.core.instrument.simple.SimpleMeterRegistry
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

    @Test
    fun `an unreachable broker does not prevent service startup`() {
        val port = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { it.localPort }
        RabbitTaskListener("127.0.0.1", port, "tester", "secret", metrics, ScheduleNotifications(store)).use {
            it.connect()
            assertEquals(0.0, connected())
        }
    }

    @Test
    fun `the listener acknowledges only committed projections retries rollback and dead letters invalid or exhausted messages`() {
        RabbitBroker().use { rabbit ->
            rabbit.start()
            val listener = RabbitTaskListener(rabbit.host, rabbit.port, rabbit.username, rabbit.password, metrics, ScheduleNotifications(store))
            rabbit.client().use { client ->
                client.createChannel().use { channel ->
                    listener.use {
                        it.connect()
                        it.connect()
                        assertEquals(1.0, connected())
                        assertEquals(1, channel.queueDeclarePassive(queue).consumerCount)
                        exercise(channel)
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

    private fun exercise(channel: Channel) {
        fun message(id: UUID, seq: Int) =
            """{"type":"TASK_COMPLETED","schemaVersion":1,"id":"$id","sequence":$seq,
               "occurredAt":"2030-01-01T00:00:00Z","taskId":"${UUID.randomUUID()}"}"""
        val broken = message(store.broken, 2)
        val invalid = message(UUID.randomUUID(), 3).replace("TASK_COMPLETED", "UNSUPPORTED")
        val last = UUID.randomUUID()
        val batch = listOf(message(store.flaky, 1), broken, invalid, message(last, 4))
        try {
            channel.confirmSelect()
            for (wire in batch) {
                channel.basicPublish("taskflow.tasks", "task.v1", MessageProperties.PERSISTENT_TEXT_PLAIN, wire.toByteArray())
            }
            channel.waitForConfirmsOrDie(5_000)
            assertTrue(store.entered.await(5, TimeUnit.SECONDS))
            // With prefetch one the other messages have to remain ready until the first commit.
            assertEquals(3, channel.queueDeclarePassive(queue).messageCount)
            assertTrue(store.committed.isEmpty())
        } finally {
            store.release.countDown()
        }
        await().atMost(15, TimeUnit.SECONDS).until {
            store.committed.size == 2 && channel.queueDeclarePassive("$queue.dead").messageCount == 2
        }
        assertEquals(listOf(store.flaky, last), store.committed.toList())
        assertEquals(3, store.flakyAttempts.get())
        assertEquals(3, store.brokenAttempts.get())
        assertEquals(setOf(broken, invalid), List(2) {
            requireNotNull(channel.basicGet("$queue.dead", true)).body.decodeToString()
        }.toSet())
        await().atMost(2, TimeUnit.SECONDS).untilAsserted {
            val results = mapOf("ack" to 2, "retry" to 4, "invalid" to 1, "exhausted" to 1)
            for ((result, count) in results) {
                assertEquals(count.toDouble(), metrics.get("taskflow.rabbit.consume").tag("result", result).counter().count())
            }
        }
    }

    private class Store : NotificationSchedule {
        val flaky = UUID.randomUUID()
        val broken = UUID.randomUUID()
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val committed = ConcurrentLinkedQueue<UUID>()
        val flakyAttempts = AtomicInteger()
        val brokenAttempts = AtomicInteger()

        override fun once(message: TaskMessage, apply: () -> Unit) {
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
