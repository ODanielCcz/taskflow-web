package com.danidev.taskflow.shared.infrastructure.adapter.input.scheduling

import com.danidev.taskflow.shared.application.MeasureQueues
import io.micrometer.core.instrument.MeterRegistry
import io.micrometer.core.instrument.MultiGauge
import io.micrometer.core.instrument.Tags
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component

@Component
class QueueMetrics(private val measure: MeasureQueues, registry: MeterRegistry) {
    private val items = MultiGauge.builder("taskflow.queue.items").register(registry)

    // Sample on a timer so that a Prometheus scrape never queries PostgreSQL.
    @Scheduled(fixedDelayString = "\${taskflow.metrics.queue-delay:30000}")
    fun sample() {
        val rows = measure.execute().map { depth ->
            MultiGauge.Row.of(Tags.of("queue", depth.queue, "state", depth.state), depth.items)
        }
        items.register(rows, true)
    }
}
