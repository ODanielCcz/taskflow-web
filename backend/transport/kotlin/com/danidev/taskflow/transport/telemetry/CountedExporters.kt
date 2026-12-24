package com.danidev.taskflow.transport.telemetry

import io.micrometer.core.instrument.Counter
import io.micrometer.core.instrument.MeterRegistry
import io.opentelemetry.sdk.common.CompletableResultCode
import io.opentelemetry.sdk.logs.data.LogRecordData
import io.opentelemetry.sdk.logs.export.LogRecordExporter
import io.opentelemetry.sdk.trace.data.SpanData
import io.opentelemetry.sdk.trace.export.SpanExporter

internal class CountedSpans(
    private val delegate: SpanExporter,
    metrics: MeterRegistry,
) : SpanExporter by delegate {
    private val failed = metrics.counter("taskflow.observations.dropped", "signal", "traces")

    override fun export(spans: Collection<SpanData>) =
        failed.track(spans.size) { delegate.export(spans) }
}

internal class CountedLogs(
    private val delegate: LogRecordExporter,
    metrics: MeterRegistry,
) : LogRecordExporter by delegate {
    private val failed = metrics.counter("taskflow.observations.dropped", "signal", "logs")

    override fun export(logs: Collection<LogRecordData>) =
        failed.track(logs.size) { delegate.export(logs) }
}

// Count only final failures reported by the exporter. The SDK can recycle a batch after export.
private fun Counter.track(size: Int, export: () -> CompletableResultCode): CompletableResultCode {
    val result = try {
        export()
    } catch (_: RuntimeException) {
        CompletableResultCode.ofFailure()
    }
    return result.whenComplete { if (!result.isSuccess) increment(size.toDouble()) }
}
