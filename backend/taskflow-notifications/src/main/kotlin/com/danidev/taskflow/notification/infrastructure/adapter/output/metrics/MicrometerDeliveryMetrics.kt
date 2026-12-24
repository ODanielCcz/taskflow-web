package com.danidev.taskflow.notification.infrastructure.adapter.output.metrics

import com.danidev.taskflow.transport.telemetry.Telemetry
import io.opentelemetry.api.trace.SpanKind
import com.danidev.taskflow.notification.application.port.output.DeliveryMetrics
import com.danidev.taskflow.notification.application.port.output.MailOutcome
import com.danidev.taskflow.notification.domain.DeliveryState
import io.micrometer.core.instrument.MeterRegistry
import org.springframework.stereotype.Component
import java.util.concurrent.TimeUnit

@Component
class MicrometerDeliveryMetrics(
    registry: MeterRegistry,
    private val telemetry: Telemetry,
) : DeliveryMetrics {
    private val results = DeliveryState.entries.associateWith {
        registry.counter("taskflow.notification.delivery", "result", it.name.lowercase())
    }
    private val durations = MailOutcome.entries.associateWith {
        registry.timer("taskflow.notification.smtp", "outcome", it.name.lowercase())
    }

    override fun observe(parent: String?, attempt: () -> DeliveryState): DeliveryState =
        telemetry.span("taskflow.reminders.dispatch", SpanKind.INTERNAL, parent) {
            attempt().also { Telemetry.result(it.name.lowercase()) }
        }

    override fun result(state: DeliveryState, count: Int) {
        results.getValue(state).increment(count.toDouble())
    }

    override fun duration(result: MailOutcome, nanos: Long) {
        durations.getValue(result).record(nanos, TimeUnit.NANOSECONDS)
    }
}
