package com.danidev.taskflow.notification.infrastructure.adapter.output.http

import com.danidev.taskflow.notification.application.ReceiptOutcome
import com.danidev.taskflow.notification.application.port.output.*
import com.danidev.taskflow.notification.domain.Reservation
import com.sun.net.httpserver.HttpServer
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
    private val client = ReminderHttpClient(url, key)
    private val calls = ConcurrentLinkedQueue<Call>()
    @Volatile private var status = 200
    @Volatile private var reply = ""

    private class Call(val method: String, val url: String, val key: String?, val body: String)

    init {
        server.createContext("/") { req ->
            req.use {
                calls.add(Call(req.requestMethod, req.requestURI.toString(), req.requestHeaders.getFirst("X-TaskFlow-Service-Key"),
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
        assertTrue(requests.all { it.key == key })
        val json = JsonMapper()
        assertEquals(json.readTree("""{"deliveryId":"${item.deliveryId}","taskId":"${item.taskId}","dueAt":"${item.dueAt}"}"""),
            json.readTree(requests.first().body))
        assertEquals(json.readTree("""{"deliveryId":"${item.deliveryId}","result":"SENT"}"""), json.readTree(requests.last().body))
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
            assertThrows<IllegalArgumentException> { ReminderHttpClient(invalid, key) }
        }
        assertThrows<IllegalArgumentException> { ReminderHttpClient(url, "short") }
    }
}
