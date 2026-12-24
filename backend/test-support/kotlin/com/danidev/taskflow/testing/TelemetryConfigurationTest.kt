package com.danidev.taskflow.testing

import com.danidev.taskflow.transport.telemetry.Telemetry
import com.danidev.taskflow.transport.telemetry.TelemetryConfiguration
import com.sun.net.httpserver.HttpServer
import io.micrometer.core.instrument.simple.SimpleMeterRegistry
import io.opentelemetry.api.trace.SpanKind
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.net.InetSocketAddress
import java.util.concurrent.ConcurrentHashMap

class TelemetryConfigurationTest {
    private val config = TelemetryConfiguration()
    private val metrics = SimpleMeterRegistry()
    private val requests = ConcurrentHashMap<String, String>()

    @Test
    fun `a blank endpoint is opt out and invalid destinations fail before sending`() {
        assertSame(Telemetry.disabled, config.telemetry("taskflow", "", 1.0, metrics))
        listOf(
            "http://key@collector", "http://example.org/path", "file:///private", "ftp://collector",
            "https://host?key=secret", "http://host#fragment", "https://host:65536", "http://host:0",
        ).forEach {
            assertThrows<IllegalArgumentException> { config.telemetry("taskflow", it, 1.0, metrics) }
        }
        listOf(-0.1, 1.01, Double.NaN, Double.POSITIVE_INFINITY).forEach {
            assertThrows<IllegalArgumentException> { config.telemetry("taskflow", "http://collector", it, metrics) }
        }
    }

    @Test
    fun `OTLP sends a safe log and a trace to the right endpoints on shutdown`() {
        collector(200) { base ->
            config.telemetry("taskflow", "$base/", 1.0, metrics).use { telemetry ->
                telemetry.span("taskflow.reminders.schedule", SpanKind.SERVER) { Telemetry.result("ok") }
            }
        }
        assertEquals(setOf("/v1/logs", "/v1/traces"), requests.keys)
        requests.values.forEach { body ->
            assertTrue(body.contains("taskflow-api"))
            assertTrue(body.contains("taskflow.reminders.schedule"))
            assertTrue(body.contains("taskflow.result"))
        }
        assertDrops(0.0)
    }

    @Test
    fun `failed batches count their records and never repeat the business operation`() {
        var calls = 0
        collector(400) { base ->
            config.telemetry("taskflow-notifications", base, 1.0, metrics).use { telemetry ->
                repeat(2) { telemetry.span("taskflow.reminders.smtp", SpanKind.CLIENT) { calls++ } }
            }
        }
        assertEquals(2, calls)
        assertEquals(2, requests.size)
        assertTrue(requests.values.all { it.contains("taskflow-notifications") })
        assertDrops(2.0)
    }

    @Test
    fun `a zero sample rate keeps a valid unsampled context and exports neither signal`() {
        collector(200) { base ->
            config.telemetry("taskflow", base, 0.0, metrics).use { telemetry ->
                telemetry.span("taskflow.http.request", SpanKind.SERVER) {
                    assertTrue(Telemetry.currentParent()!!.endsWith("-00"))
                }
            }
        }
        assertTrue(requests.isEmpty())
        assertDrops(0.0)
    }

    private fun assertDrops(expected: Double) {
        for (signal in listOf("logs", "traces")) {
            assertEquals(expected, metrics.get("taskflow.observations.dropped").tag("signal", signal).counter().count())
        }
    }

    private fun collector(status: Int, test: (String) -> Unit) {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/") { exchange ->
            exchange.use {
                requests[it.requestURI.path] = it.requestBody.readBytes().toString(Charsets.ISO_8859_1)
                it.responseHeaders.set("Content-Type", "application/x-protobuf")
                it.sendResponseHeaders(status, -1)
            }
        }
        server.start()
        try {
            test("http://127.0.0.1:${server.address.port}")
        } finally {
            server.stop(0)
        }
    }
}
