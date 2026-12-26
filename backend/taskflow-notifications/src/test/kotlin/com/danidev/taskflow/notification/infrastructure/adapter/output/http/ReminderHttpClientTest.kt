package com.danidev.taskflow.notification.infrastructure.adapter.output.http

import com.danidev.taskflow.notification.application.ReceiptOutcome
import com.danidev.taskflow.notification.application.port.output.*
import com.danidev.taskflow.notification.domain.Reservation
import com.danidev.taskflow.testing.ReminderContract
import com.danidev.taskflow.testing.TraceRecorder
import com.danidev.taskflow.transport.tls.InternalTls
import com.sun.net.httpserver.Headers
import com.sun.net.httpserver.HttpServer
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.trace.SpanKind
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import tools.jackson.databind.json.JsonMapper
import java.net.InetSocketAddress
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentLinkedQueue

class ReminderHttpClientTest {
    private val key = UUID.randomUUID().toString()
    private val item = Reservation(UUID.randomUUID(), UUID.randomUUID(), 1, Instant.now(), UUID.randomUUID(), UUID.randomUUID())
    private val receipt = Receipt(item.id, item.deliveryId, ReceiptResult.SENT)
    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    private val url = "http://127.0.0.1:${server.address.port}"
    private val local = InternalTls("")
    private val client = ReminderHttpClient(url, key, tls = local)
    private val calls = ConcurrentLinkedQueue<Call>()
    @Volatile private var status = 200
    @Volatile private var reply = ""

    private class Call(val method: String, val url: String, val headers: Headers, val body: String)

    init {
        server.createContext("/") { req ->
            req.use {
                calls.add(Call(req.requestMethod, req.requestURI.toString(), req.requestHeaders,
                    req.requestBody.bufferedReader().readText()))
                val body = reply.toByteArray()
                if (status == 307) req.responseHeaders.add("Location", "$url/redirect")
                req.sendResponseHeaders(status, if (status == 204) -1 else body.size.toLong())
                if (status != 204) req.responseBody.write(body)
            }
        }
        server.start()
    }

    @AfterEach
    fun close() {
        client.close()
        server.stop(0)
    }

    @Test
    fun `worker uses the v1 provider contract for consent changes and receipts`() {
        val contract = ReminderContract(item.id, item.taskId, item.deliveryId, item.dueAt)
        reply = contract.ready("ana@example.org")
        val ready = client.authorize(item) as Authorization.Ready
        assertEquals("Riego", ready.title)
        assertEquals("ana@example.org", ready.address)
        val json = JsonMapper()
        val first = calls.remove()
        assertEquals(contract.authorize, first.url)
        assertEquals(json.readTree(contract.request), json.readTree(first.body))
        reply = contract.defer
        assertEquals(Authorization.Defer, client.authorize(item))
        reply = contract.stop
        assertEquals(Authorization.Stop, client.authorize(item))
        status = 204
        assertEquals(ReceiptOutcome.ACCEPTED, client.send(receipt))
        assertEquals(contract.receipt, calls.last().url)
        assertEquals(json.readTree(contract.sent), json.readTree(calls.last().body))
    }

    @Test
    fun `sends only the service key and identifiers required by each versioned endpoint`() {
        reply = """{"decision":"READY","address":"ana@example.org","title":"Jardín"}"""
        val content = client.authorize(item) as Authorization.Ready
        assertEquals("ana@example.org", content.address)
        assertEquals("Jardín", content.title)
        assertFalse(content.toString().contains(content.address))
        status = 204
        assertEquals(ReceiptOutcome.ACCEPTED, client.send(receipt))
        val base = "/internal/v1/reminders/${item.id}"
        val requests = calls.toList()
        assertEquals(listOf("POST", "PUT"), requests.map { it.method })
        assertEquals(listOf("$base/authorize", "$base/receipt"), requests.map { it.url })
        assertTrue(requests.all { it.headers.getFirst("X-TaskFlow-Service-Key") == key })
        assertTrue(requests.none { it.headers.containsKey("traceparent") })
        val json = JsonMapper()
        assertEquals(json.readTree("""{"deliveryId":"${item.deliveryId}","taskId":"${item.taskId}","dueAt":"${item.dueAt}"}"""),
            json.readTree(requests.first().body))
        assertEquals(json.readTree("""{"deliveryId":"${item.deliveryId}","result":"SENT"}"""), json.readTree(requests.last().body))
    }

    @Test
    fun `authorization and receipt each propagate their own client span without private data`() = TraceRecorder().use { recorder ->
        val saved = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
        ReminderHttpClient(url, key, recorder.telemetry, local).use { traced ->
            recorder.telemetry.span("test", SpanKind.INTERNAL) {
                reply = """{"decision":"READY","address":"ana@example.org","title":"Jardín"}"""
                assertTrue(traced.authorize(item) is Authorization.Ready)
                status = 204
                assertEquals(ReceiptOutcome.ACCEPTED, traced.send(receipt.copy(traceParent = saved)))
                assertEquals(ReceiptOutcome.ACCEPTED, traced.send(receipt))
            }
        }
        val parent = recorder.spans.single { it.name == "test" }
        val spans = recorder.spans.filter { it.kind == SpanKind.CLIENT }
        assertEquals(listOf("taskflow.reminders.authorize", "taskflow.reminders.receipt", "taskflow.reminders.receipt"),
            spans.map { it.name })
        assertEquals(listOf("ready", "accepted", "accepted"), spans.map { it.attributes[AttributeKey.stringKey("taskflow.result")] })
        val (authorization, resumed, fresh) = spans
        assertEquals(parent.traceId, authorization.traceId)
        assertEquals(parent.spanId, authorization.parentSpanId)
        assertEquals("4bf92f3577b34da6a3ce929d0e0e4736", resumed.traceId)
        assertEquals("00f067aa0ba902b7", resumed.parentSpanId)
        assertFalse(fresh.parentSpanContext.isValid)
        assertEquals(3, calls.size)
        for ((call, span) in calls.zip(spans)) {
            assertEquals(listOf("00-${span.traceId}-${span.spanId}-01"), call.headers["traceparent"])
            assertFalse(call.body.contains("traceparent", ignoreCase = true))
            assertFalse(call.body.contains(saved))
            assertTrue(call.headers.getFirst("X-TaskFlow-Service-Key") == key)
            assertNull(call.headers["tracestate"])
            assertNull(call.headers["baggage"])
        }
        val exported = recorder.spans.toString() + recorder.logs.toString()
        assertTrue(listOf(key, "ana@example.org", "Jardín", item.id.toString(), item.taskId.toString(), item.deliveryId.toString())
            .none { exported.contains(it) })
    }

    @Test
    fun `records only known decisions and maps unexpected inputs to existing outcomes`() = TraceRecorder().use { recorder ->
        ReminderHttpClient(url, key, recorder.telemetry, local).use { traced ->
            for (decision in listOf("DEFER", "STOP", "private-value")) {
                reply = """{"decision":"$decision"}"""
                traced.authorize(item)
            }
            status = 400
            traced.send(receipt)
            status = 503
            traced.send(receipt)
        }
        assertEquals(listOf("defer", "stop", "unavailable", "rejected", "retry"),
            recorder.spans.map { it.attributes[AttributeKey.stringKey("taskflow.result")] })
        assertFalse((recorder.spans.toString() + recorder.logs.toString()).contains("private-value"))
    }

    @Test
    fun `never follows a redirect with the key or accepts a malformed authorization`() {
        reply = """{"decision":"STOP"}"""
        assertEquals(Authorization.Stop, client.authorize(item))
        reply = """{"decision":"DEFER"}"""
        assertEquals(Authorization.Defer, client.authorize(item))
        for (bad in listOf("{}", "bad", """{"decision":"ALLOW"}""", """{"decision":"READY"}""",
            """{"decision":"READY","address":"x","title":false}""", """{"decision":"STOP","decision":"READY"}""")) {
            reply = bad
            assertEquals(Authorization.Unavailable, client.authorize(item))
        }
        status = 307
        assertEquals(Authorization.Unavailable, client.authorize(item))
        assertEquals(ReceiptOutcome.RETRY, client.send(receipt))
        assertTrue(calls.none { it.url == "/redirect" })
    }

    @Test
    fun `only a confirmed receipt is acknowledged and a transport failure is retried`() {
        for (code in listOf(200, 401, 403, 404, 408, 429, 500, 503)) {
            status = code
            assertEquals(ReceiptOutcome.RETRY, client.send(receipt))
        }
        status = 400
        assertEquals(ReceiptOutcome.REJECTED, client.send(receipt))
        server.stop(0)
        assertEquals(Authorization.Unavailable, client.authorize(item))
        assertEquals(ReceiptOutcome.RETRY, client.send(receipt))
    }

    @Test
    fun `foreign schemes embedded credentials query strings and weak keys are rejected`() {
        for (invalid in listOf("file:///test", "http://login@host", "$url/path", "$url?q=1", "$url#anchor")) {
            assertThrows<IllegalArgumentException> { ReminderHttpClient(invalid, key, tls = local) }
        }
        assertThrows<IllegalArgumentException> { ReminderHttpClient(url, "short", tls = local) }
    }
}
