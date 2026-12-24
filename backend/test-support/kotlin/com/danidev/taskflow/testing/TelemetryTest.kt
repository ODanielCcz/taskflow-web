package com.danidev.taskflow.testing

import com.danidev.taskflow.transport.telemetry.Telemetry
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.logs.Severity
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.api.trace.StatusCode
import io.opentelemetry.sdk.trace.samplers.Sampler
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

class TelemetryTest {
    private val parent = "00-51bc3b2e14ffba34b894128c2d5dc906-5188a77b8e49302f-01"
    private val result = AttributeKey.stringKey("taskflow.result")

    @Test
    fun `the saved parent survives a handoff and both logs resolve to the right spans`() {
        TraceRecorder().use { recorder ->
            val telemetry = recorder.telemetry
            assertNull(Telemetry.currentParent())
            telemetry.span("receive", SpanKind.CONSUMER, parent) {
                val active = Telemetry.currentParent()
                assertNotNull(active)
                telemetry.span("send", SpanKind.CLIENT) { Telemetry.result("accepted") }
                assertEquals(active, Telemetry.currentParent())
                Telemetry.result("ack")
            }
            assertNull(Telemetry.currentParent())
            val (child, root) = recorder.spans
            assertEquals("5188a77b8e49302f", root.parentSpanId)
            assertEquals("51bc3b2e14ffba34b894128c2d5dc906", root.traceId)
            assertEquals(root.spanId, child.parentSpanId)
            assertEquals(root.traceId, child.traceId)
            assertEquals("ack", root.attributes.get(result))
            assertEquals("accepted", child.attributes.get(result))
            assertEquals(listOf("accepted", "ack"), recorder.logs.map { it.attributes.get(result) })
            assertEquals(listOf(child.spanId, root.spanId), recorder.logs.map { it.spanContext.spanId })
            assertTrue(recorder.logs.all { it.spanContext.traceId == root.traceId && it.severity == Severity.INFO })
        }
    }

    @Test
    fun `malformed parents start fresh without inheriting another item on the thread`() {
        TraceRecorder().use { recorder ->
            val telemetry = recorder.telemetry
            val invalid = listOf(null, "", "not-a-trace", "$parent-extra", parent.uppercase(),
                parent.replace("5188a77b8e49302f", "0000000000000000"), parent.replaceRange(3, 35, "0".repeat(32)))
            telemetry.span("unrelated", SpanKind.INTERNAL, parent) {
                invalid.forEach { value ->
                    telemetry.span("receive", SpanKind.CONSUMER, value) { assertNotNull(Telemetry.currentParent()) }
                }
            }
            assertEquals(invalid.size, recorder.spans.count { !it.parentSpanContext.isValid })
            assertEquals(invalid.size + 1, recorder.spans.map { it.traceId }.distinct().size)
        }
    }

    @Test
    fun `exception propagates once without copying its message or stack to the telemetry`() {
        val problem = IllegalStateException("private@example.org")
        TraceRecorder().use { recorder ->
            var calls = 0
            val thrown = assertThrows<IllegalStateException> {
                recorder.telemetry.span("send", SpanKind.CLIENT) {
                    calls++
                    throw problem
                }
            }
            assertSame(problem, thrown)
            assertEquals(1, calls)
            assertNull(Telemetry.currentParent())
            val span = recorder.spans.single()
            assertEquals(StatusCode.ERROR, span.status.statusCode)
            assertTrue(span.events.isEmpty())
            assertEquals("error", span.attributes.get(result))
            assertEquals(Severity.ERROR, recorder.logs.single().severity)
            assertFalse((span.toString() + recorder.logs.toString()).contains("private@example.org"))
        }
    }

    @Test
    fun `an unrecognized result cannot export a free form string`() {
        TraceRecorder().use { recorder ->
            recorder.telemetry.span("send", SpanKind.CLIENT) { Telemetry.result("private@example.org") }
            assertEquals("unknown", recorder.spans.single().attributes.get(result))
            assertEquals("unknown", recorder.logs.single().attributes.get(result))
        }
    }

    @Test
    fun `an unsampled decision follows the parent through a queue without producing orphan logs`() {
        TraceRecorder().use { recorder ->
            val next = recorder.telemetry.span("task", SpanKind.CONSUMER, parent.dropLast(1) + "0") {
                Telemetry.currentParent()
            }
            assertTrue(next?.endsWith("-00") == true)
            assertTrue(recorder.spans.isEmpty())
            assertTrue(recorder.logs.isEmpty())
        }
        TraceRecorder(Sampler.alwaysOff()).use { recorder ->
            assertEquals(7, recorder.telemetry.span("task", SpanKind.INTERNAL) { 7 })
            assertTrue(recorder.spans.isEmpty())
            assertTrue(recorder.logs.isEmpty())
        }
        assertNull(Telemetry.disabled.span("off", SpanKind.INTERNAL) { Telemetry.currentParent() })
    }

    @Test
    fun `a new root survives two handoffs including the SDK random flag`() {
        TraceRecorder().use { recorder ->
            val telemetry = recorder.telemetry
            val first = telemetry.span("schedule", SpanKind.SERVER, null) { Telemetry.currentParent()!! }
            assertTrue(first.endsWith("-01"))
            val next = telemetry.span("publish", SpanKind.PRODUCER, first) { Telemetry.currentParent()!! }
            telemetry.span("receive", SpanKind.CONSUMER, next.dropLast(1) + "3") { Telemetry.result("ack") }
            val (server, publisher, consumer) = recorder.spans
            assertEquals(server.traceId, consumer.traceId)
            assertEquals(server.spanId, publisher.parentSpanId)
            assertEquals(publisher.spanId, consumer.parentSpanId)
        }
    }

    @Test
    fun `disabled instrumentation cannot access or change another active operation`() {
        TraceRecorder().use { recorder ->
            recorder.telemetry.span("schedule", SpanKind.SERVER) {
                val original = Telemetry.currentParent()
                Telemetry.disabled.span("send", SpanKind.CLIENT) {
                    assertNull(Telemetry.currentParent())
                    Telemetry.result("invalid")
                }
                assertEquals(original, Telemetry.currentParent())
            }
            assertEquals("ok", recorder.spans.single().attributes.get(result))
        }
    }
}
