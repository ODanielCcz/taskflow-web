package com.danidev.taskflow.infrastructure

import org.springframework.web.servlet.HandlerMapping
import com.danidev.taskflow.delivery.infrastructure.configuration.ServiceKey
import com.danidev.taskflow.testing.TraceRecorder
import com.danidev.taskflow.transport.telemetry.Telemetry
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.api.trace.StatusCode
import io.opentelemetry.sdk.trace.samplers.Sampler
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse
import java.util.UUID

class HttpTelemetryFilterTest {
    private val secret = "secret-service-key".repeat(2)
    private val task = UUID.randomUUID()
    private val external = "00-51bc3b2e14ffba34b894128c2d5dc906-5188a77b8e49302f-01"
    private val service = ServiceKey(secret)
    private val result = AttributeKey.stringKey("taskflow.result")

    @Test
    fun `public schedules ignore external identifiers and leave sensitive details out of both signals`() {
        TraceRecorder().use { recorder ->
            val request = MockHttpServletRequest("PUT", "/api/tasks/$task/reminder").apply {
                addHeader("traceparent", external)
                addHeader("X-TaskFlow-Service-Key", secret)
                addHeader("baggage", "email=private@example.org")
                queryString = "query=private@example.org"
            }
            val response = MockHttpServletResponse()
            HttpTelemetryFilter(recorder.telemetry, service::authorizes).doFilter(request, response) { _, _ ->
                request.setAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE, "/api/tasks/{id}/reminder")
                assertNotNull(Telemetry.currentParent())
                response.status = 204
            }
            val root = recorder.spans.single()
            assertEquals("taskflow.reminders.schedule", root.name)
            assertEquals(SpanKind.SERVER, root.kind)
            assertEquals("ok", root.attributes.get(result))
            assertEquals("PUT", root.attributes.get(AttributeKey.stringKey("http.request.method")))
            assertEquals("/api/tasks/{id}/reminder", root.attributes.get(AttributeKey.stringKey("http.route")))
            assertEquals(204L, root.attributes.get(AttributeKey.longKey("http.response.status_code")))
            assertEquals(root.traceId, response.getHeader("X-Trace-Id"))
            assertFalse(root.parentSpanContext.isValid)
            assertFalse(external.contains(root.traceId))
            val exported = root.toString() + recorder.logs.single()
            listOf(secret, task.toString(), "private@example.org", "traceparent").forEach { assertFalse(it in exported) }
            assertNull(Telemetry.currentParent())
        }
    }

    @Test
    fun `only one header on a service authenticated request may continue the parent`() {
        TraceRecorder().use { recorder ->
            val filter = HttpTelemetryFilter(recorder.telemetry, service::authorizes)
            fun internal(key: String, duplicate: Boolean = false, bearer: Boolean = false) {
                val request = MockHttpServletRequest("POST", "/internal/v1/reminders/$task/authorize").apply {
                    addHeader("X-TaskFlow-Service-Key", key)
                    addHeader("traceparent", external)
                    if (duplicate) addHeader("traceparent", external)
                    if (bearer) addHeader("Authorization", "Bearer untrusted")
                }
                val response = MockHttpServletResponse()
                filter.doFilter(request, response) { _, _ -> response.status = if (service.authorizes(request)) 200 else 401 }
            }
            internal(secret)
            internal("bad")
            internal(secret, duplicate = true)
            internal(secret, bearer = true)
            val authorized = recorder.spans.first()
            assertEquals("taskflow.internal.authorize", authorized.name)
            assertEquals("5188a77b8e49302f", authorized.parentSpanId)
            assertTrue(recorder.spans.drop(1).all { !it.parentSpanContext.isValid })
            assertEquals(listOf("ok", "client_error", "ok", "client_error"), recorder.spans.map { it.attributes.get(result) })
        }
    }

    @Test
    fun `an old key can continue private traces only during the rotation window`() {
        val old = UUID.randomUUID().toString()
        TraceRecorder().use { recorder ->
            for (configured in listOf(ServiceKey(secret, old), service)) {
                val request = MockHttpServletRequest("PUT", "/internal/v1/reminders/$task/receipt").apply {
                    addHeader("X-TaskFlow-Service-Key", old)
                    addHeader("traceparent", external)
                }
                HttpTelemetryFilter(recorder.telemetry, configured::authorizes)
                    .doFilter(request, MockHttpServletResponse()) { _, _ -> }
            }
            assertEquals("5188a77b8e49302f", recorder.spans.first().parentSpanId)
            assertFalse(recorder.spans.last().parentSpanContext.isValid)
            assertFalse(old in recorder.spans.toString() + recorder.logs)
        }
    }

    @Test
    fun `recognizes private receipts and failed HTTP calls without copying dynamic paths`() {
        TraceRecorder().use { recorder ->
            val filter = HttpTelemetryFilter(recorder.telemetry, service::authorizes)
            val cases = listOf(
                Triple("PUT", "/internal/v1/reminders/$task/receipt", "taskflow.internal.receipt"),
                Triple("POST", "/api/auth/login", "taskflow.auth.login"),
                Triple("POST", "/api/auth/register", "taskflow.auth.register"),
                Triple("GET", "/api/private@example.org", "taskflow.http.request"),
            )
            cases.forEach { (method, path, _) ->
                val req = MockHttpServletRequest(method, path).apply { addHeader("X-TaskFlow-Service-Key", secret) }
                val res = MockHttpServletResponse()
                filter.doFilter(req, res) { _, _ -> res.status = 503 }
            }
            assertEquals(cases.map { it.third }, recorder.spans.map { it.name })
            assertTrue(recorder.spans.all { it.status.statusCode == StatusCode.ERROR && it.attributes.get(result) == "server_error" })
            assertFalse("private@example.org" in recorder.logs.toString())
        }
    }

    @Test
    fun `unmapped requests expose neither their raw URI nor an arbitrary method`() {
        TraceRecorder().use { recorder ->
            val req = MockHttpServletRequest("UNTRUSTED", "/api/$task").apply {
                setAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE, requestURI)
            }
            val res = MockHttpServletResponse()
            HttpTelemetryFilter(recorder.telemetry, service::authorizes).doFilter(req, res) { _, _ -> res.status = 404 }
            val span = recorder.spans.single()
            assertEquals("_OTHER", span.attributes.get(AttributeKey.stringKey("http.request.method")))
            assertNull(span.attributes.get(AttributeKey.stringKey("http.route")))
            assertFalse(task.toString() in span.toString())
        }
    }

    @Test
    fun `probes and unsampled or disabled requests never advertise a nonexistent trace`() {
        var calls = 0
        fun call(telemetry: Telemetry, path: String) {
            val res = MockHttpServletResponse()
            HttpTelemetryFilter(telemetry, service::authorizes).doFilter(MockHttpServletRequest("GET", path), res) { _, _ -> calls++ }
            assertNull(res.getHeader("X-Trace-Id"))
        }
        TraceRecorder().use { recorder ->
            listOf("/actuator/health", "/actuator/prometheus", "/readyz", "/livez").forEach { call(recorder.telemetry, it) }
            assertTrue(recorder.spans.isEmpty())
        }
        TraceRecorder(Sampler.alwaysOff()).use { call(it.telemetry, "/api/tasks") }
        call(Telemetry.disabled, "/api/tasks")
        assertEquals(6, calls)
    }
}
