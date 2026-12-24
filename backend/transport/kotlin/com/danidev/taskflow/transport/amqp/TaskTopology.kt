package com.danidev.taskflow.transport.amqp

import com.rabbitmq.client.BuiltinExchangeType
import com.rabbitmq.client.Channel

// The two deployables can start in either order. Both declare the same v1 topology.
internal object TaskTopology {
    const val EXCHANGE = "taskflow.tasks"
    const val ROUTE = "task.v1"
    const val QUEUE = "taskflow.notifications"
    private const val DEAD = "$QUEUE.dead"

    fun declare(channel: Channel) {
        channel.exchangeDeclare(EXCHANGE, BuiltinExchangeType.DIRECT, true)
        channel.queueDeclare(DEAD, true, false, false, mapOf("x-queue-type" to "quorum"))
        val arguments = mapOf(
            "x-queue-type" to "quorum",
            "x-delivery-limit" to 5,
            "x-dead-letter-exchange" to "",
            "x-dead-letter-routing-key" to DEAD,
            "x-dead-letter-strategy" to "at-least-once",
            "x-overflow" to "reject-publish",
        )
        channel.queueDeclare(QUEUE, true, false, false, arguments)
        channel.queueBind(QUEUE, EXCHANGE, ROUTE)
    }
}
