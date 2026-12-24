package com.danidev.taskflow.transport.telemetry

import io.micrometer.core.instrument.MeterRegistry
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.exporter.otlp.http.logs.OtlpHttpLogRecordExporter
import io.opentelemetry.exporter.otlp.http.trace.OtlpHttpSpanExporter
import io.opentelemetry.sdk.logs.SdkLoggerProvider
import io.opentelemetry.sdk.logs.export.BatchLogRecordProcessor
import io.opentelemetry.sdk.resources.Resource
import io.opentelemetry.sdk.trace.SdkTracerProvider
import io.opentelemetry.sdk.trace.export.BatchSpanProcessor
import io.opentelemetry.sdk.trace.samplers.Sampler
import org.springframework.beans.factory.annotation.Value
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import java.net.URI
import java.time.Duration

@Configuration(proxyBeanMethods = false)
class TelemetryConfiguration {
    @Bean
    fun telemetry(
        @Value("\${spring.application.name}") application: String,
        @Value("\${taskflow.otlp.endpoint:}") endpoint: String,
        @Value("\${taskflow.trace.sample-rate:1.0}") sampleRate: Double,
        metrics: MeterRegistry,
    ): Telemetry {
        require(sampleRate in 0.0..1.0) { "TASKFLOW_TRACE_SAMPLE_RATE must be between 0 and 1" }
        if (endpoint.isBlank()) return Telemetry.disabled
        val base = collector(endpoint)
        val name = if (application == "taskflow") "taskflow-api" else application
        val resource = Resource.create(Attributes.of(AttributeKey.stringKey("service.name"), name))
        val traces = tracerProvider(resource, base, sampleRate, metrics)
        val logs = loggerProvider(resource, base, metrics)
        return Telemetry(traces.get("taskflow"), logs.get("taskflow")) {
            traces.close()
            logs.close()
        }
    }

    private fun collector(endpoint: String): String {
        val uri = URI.create(endpoint)
        require(uri.scheme in setOf("http", "https") && uri.host != null && uri.userInfo == null &&
            uri.rawPath in setOf("", "/") && uri.query == null && uri.fragment == null &&
            (uri.port == -1 || uri.port in 1..65535)) {
            "TASKFLOW_OTLP_ENDPOINT must be an HTTP(S) origin without credentials, path, query or fragment"
        }
        return endpoint.removeSuffix("/")
    }

    private fun tracerProvider(resource: Resource, base: String, rate: Double, metrics: MeterRegistry): SdkTracerProvider {
        val exporter = OtlpHttpSpanExporter.builder().setEndpoint("$base/v1/traces")
            .setConnectTimeout(CONNECT_TIMEOUT).setTimeout(TIMEOUT).build()
        val batch = BatchSpanProcessor.builder(CountedSpans(exporter, metrics))
            .setScheduleDelay(DELAY).setMaxQueueSize(QUEUE).setMaxExportBatchSize(BATCH)
            .setExporterTimeout(PROCESSOR_TIMEOUT).build()
        return SdkTracerProvider.builder().setResource(resource).addSpanProcessor(batch)
            .setSampler(Sampler.parentBased(Sampler.traceIdRatioBased(rate))).build()
    }

    private fun loggerProvider(resource: Resource, base: String, metrics: MeterRegistry): SdkLoggerProvider {
        val exporter = OtlpHttpLogRecordExporter.builder().setEndpoint("$base/v1/logs")
            .setConnectTimeout(CONNECT_TIMEOUT).setTimeout(TIMEOUT).build()
        val batch = BatchLogRecordProcessor.builder(CountedLogs(exporter, metrics))
            .setScheduleDelay(DELAY).setMaxQueueSize(QUEUE).setMaxExportBatchSize(BATCH)
            .setExporterTimeout(PROCESSOR_TIMEOUT).build()
        return SdkLoggerProvider.builder().setResource(resource).addLogRecordProcessor(batch).build()
    }

    private companion object {
        const val QUEUE = 2048
        const val BATCH = 256
        val DELAY: Duration = Duration.ofSeconds(1)
        val CONNECT_TIMEOUT: Duration = Duration.ofSeconds(2)
        val TIMEOUT: Duration = Duration.ofSeconds(3)
        val PROCESSOR_TIMEOUT: Duration = Duration.ofSeconds(5)
    }
}
