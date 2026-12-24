package com.danidev.taskflow.task.infrastructure.adapter.input.scheduling

import com.danidev.taskflow.task.application.PublicationResult
import com.danidev.taskflow.task.application.PublishTaskEvents
import io.micrometer.core.instrument.MeterRegistry
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component

@Component
@ConditionalOnProperty(name = ["taskflow.events.enabled"], havingValue = "true", matchIfMissing = true)
class TaskEventWorker(private val publisher: PublishTaskEvents, metrics: MeterRegistry) {
    private val results = PublicationResult.entries.associateWith {
        metrics.counter("taskflow.outbox.events", "result", it.name.lowercase())
    }

    @Scheduled(fixedDelayString = "\${taskflow.events.delay:1000}")
    fun publish() = publisher.execute { outcome ->
        results.getValue(outcome).increment()
    }
}
