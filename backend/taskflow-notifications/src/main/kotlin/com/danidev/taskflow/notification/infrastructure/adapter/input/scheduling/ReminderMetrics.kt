package com.danidev.taskflow.notification.infrastructure.adapter.input.scheduling

import com.danidev.taskflow.notification.application.MaintainQueues
import io.micrometer.core.instrument.MeterRegistry
import io.micrometer.core.instrument.MultiGauge
import io.micrometer.core.instrument.Tags
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component

@Component
class ReminderMetrics(private val queues: MaintainQueues, registry: MeterRegistry) {
    private val totals = MultiGauge.builder("taskflow.reminder.window").register(registry)
    private val age = MultiGauge.builder("taskflow.reminder.oldest.seconds").register(registry)
    private val delay = MultiGauge.builder("taskflow.reminder.delay.p95.seconds").register(registry)
    private val timestamp = MultiGauge.builder("taskflow.reminder.sample.timestamp.seconds").register(registry)

    // Publish the timestamp last. A failed query cannot refresh stale data.
    @Scheduled(fixedDelayString = "\${taskflow.metrics.queue-delay:30000}")
    fun sample() {
        val window = queues.reminders()
        totals.register(window.counts.map { (outcome, count) ->
            MultiGauge.Row.of(Tags.of("outcome", outcome.name.lowercase()), count)
        }, true)
        age.register(listOf(row(window.oldestSeconds)), true)
        delay.register(listOfNotNull(window.delayP95Seconds?.let(::row)), true)
        val instant = window.sampledAt
        timestamp.register(listOf(row(instant.epochSecond + instant.nano / 1e9)), true)
    }

    private fun row(value: Double) = MultiGauge.Row.of(Tags.empty(), value)
}
