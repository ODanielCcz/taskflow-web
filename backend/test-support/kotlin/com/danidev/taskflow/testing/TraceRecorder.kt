package com.danidev.taskflow.testing

import com.danidev.taskflow.transport.telemetry.Telemetry
import io.opentelemetry.sdk.logs.SdkLoggerProvider
import io.opentelemetry.sdk.logs.export.SimpleLogRecordProcessor
import io.opentelemetry.sdk.testing.exporter.InMemoryLogRecordExporter
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter
import io.opentelemetry.sdk.trace.SdkTracerProvider
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor
import io.opentelemetry.sdk.trace.samplers.Sampler

class TraceRecorder(sampler: Sampler = Sampler.parentBased(Sampler.alwaysOn())) : AutoCloseable {
    private val events = InMemoryLogRecordExporter.create()
    private val traces = InMemorySpanExporter.create()
    private val tracer = SdkTracerProvider.builder().setSampler(sampler)
        .addSpanProcessor(SimpleSpanProcessor.create(traces)).build()
    private val logger = SdkLoggerProvider.builder()
        .addLogRecordProcessor(SimpleLogRecordProcessor.create(events)).build()
    val telemetry = Telemetry(tracer.get("taskflow"), logger.get("taskflow"))
    val spans get() = traces.finishedSpanItems
    val logs get() = events.finishedLogRecordItems

    override fun close() {
        tracer.close()
        logger.close()
    }
}
