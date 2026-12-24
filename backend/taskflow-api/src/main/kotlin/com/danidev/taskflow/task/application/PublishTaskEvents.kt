package com.danidev.taskflow.task.application

import com.danidev.taskflow.task.application.port.output.TaskEventPublisher
import com.danidev.taskflow.task.application.port.output.TaskOutbox
import java.time.Duration

enum class PublicationResult { PUBLISHED, RETRY, FAILED, STALE }

class PublishTaskEvents(private val outbox: TaskOutbox, private val publisher: TaskEventPublisher) {
    private val backoff = listOf(5L, 30L, 120L, 600L).map(Duration::ofSeconds)

    fun execute(observe: (PublicationResult) -> Unit) {
        repeat(100) {
            val item = outbox.claim() ?: return
            try {
                publisher.publish(item.message)
            } catch (_: RuntimeException) {
                // Keep sensitive exception data out of logs. A missing confirm must not advance this outbox row.
                val delay = backoff.getOrNull(item.attempt - 1)
                val applied = outbox.fail(item, delay)
                observe(when {
                    !applied -> PublicationResult.STALE
                    delay == null -> PublicationResult.FAILED
                    else -> PublicationResult.RETRY
                })
                return@repeat
            }
            observe(if (outbox.acknowledge(item)) PublicationResult.PUBLISHED else PublicationResult.STALE)
        }
    }
}
