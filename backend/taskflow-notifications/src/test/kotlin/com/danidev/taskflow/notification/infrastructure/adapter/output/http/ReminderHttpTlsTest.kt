package com.danidev.taskflow.notification.infrastructure.adapter.output.http

import com.danidev.taskflow.testing.TlsFixture
import com.danidev.taskflow.transport.tls.InternalTls
import com.sun.net.httpserver.HttpsConfigurator
import com.sun.net.httpserver.HttpsServer
import java.net.InetSocketAddress
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.file.Path
import java.time.Duration
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLHandshakeException
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestInstance
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.io.TempDir

@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class ReminderHttpTlsTest {
    private lateinit var fixture: TlsFixture
    private lateinit var tls: InternalTls
    private val key = UUID.randomUUID().toString()

    @BeforeAll
    fun certificates(@TempDir dir: Path) {
        fixture = TlsFixture(dir)
        tls = InternalTls(fixture.ca.toString())
    }

    @Test
    fun `with a CA the service key may only go to the private HTTPS origin`() {
        ReminderHttpClient("https://api:8080", key, tls = tls).close()
        for (url in listOf(
            "http://api:8080", "https://api", "https://api:443", "https://other:8080", "https://api:8080/path",
            "https://user@api:8080", "https://api:8080?x=1", "https://api:8080#fragment", "http://127.0.0.1:8080",
        )) {
            assertThrows<IllegalArgumentException> { ReminderHttpClient(url, key, tls = tls).close() }
        }
        for (url in listOf("http://api:8080", "https://api:8080", "http://external.invalid")) {
            assertThrows<IllegalArgumentException> { ReminderHttpClient(url, key, tls = InternalTls("")).close() }
        }
    }

    @Test
    fun `the HTTPS transport checks CA and hostname and refuses redirects`() {
        val calls = AtomicInteger()
        val server = HttpsServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.httpsConfigurator = HttpsConfigurator(fixture.server)
        server.createContext("/") { request ->
            request.use {
                calls.incrementAndGet()
                it.responseHeaders.add("Location", "/redirect")
                it.sendResponseHeaders(307, -1)
            }
        }
        server.start()
        try {
            val port = server.address.port
            privateHttpClient(tls).use { trusted ->
                assertEquals(307, response(trusted, "127.0.0.1", port))
                assertThrows<SSLHandshakeException> { response(trusted, "localhost", port) }
            }
            privateHttpClient(InternalTls(fixture.otherCa.toString())).use { foreign ->
                assertThrows<SSLHandshakeException> { response(foreign, "127.0.0.1", port) }
            }
            HttpClient.newHttpClient().use { unmodified ->
                assertThrows<SSLHandshakeException> { response(unmodified, "127.0.0.1", port) }
            }
            assertEquals(1, calls.get())
        } finally {
            server.stop(0)
        }
    }

    private fun response(client: HttpClient, host: String, port: Int): Int {
        val request = HttpRequest.newBuilder(URI.create("https://$host:$port/"))
            .timeout(Duration.ofSeconds(4)).GET().build()
        return client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode()
    }
}
