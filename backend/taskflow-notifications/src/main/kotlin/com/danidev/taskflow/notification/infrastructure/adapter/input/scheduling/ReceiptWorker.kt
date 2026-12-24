package com.danidev.taskflow.notification.infrastructure.adapter.input.scheduling

import com.danidev.taskflow.notification.application.PublishReceipts
import io.micrometer.core.instrument.MeterRegistry
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component

@Component
@ConditionalOnProperty(name = ["taskflow.receipts.enabled"], havingValue = "true", matchIfMissing = true)
class ReceiptWorker(private val receipts: PublishReceipts, private val registry: MeterRegistry) {
    @Scheduled(fixedDelayString = "\${taskflow.receipts.delay:1000}")
    fun publish() = receipts.execute { outcome ->
        registry.counter("taskflow.notification.receipts", "result", outcome.name.lowercase()).increment()
    }
}
