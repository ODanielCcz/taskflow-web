package com.danidev.taskflow.notification.infrastructure.adapter.output.mail

import com.danidev.taskflow.notification.application.port.output.MailOutcome
import com.danidev.taskflow.testing.TraceRecorder
import com.danidev.taskflow.transport.telemetry.Telemetry
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.trace.SpanKind
import jakarta.mail.MessagingException
import jakarta.mail.SendFailedException
import jakarta.mail.internet.InternetAddress
import jakarta.mail.internet.MimeMessage
import org.eclipse.angus.mail.util.MailConnectException
import org.eclipse.angus.mail.util.SocketConnectException
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import org.junit.jupiter.params.provider.ValueSource
import org.springframework.mail.MailAuthenticationException
import org.springframework.mail.MailException
import org.springframework.mail.MailSendException
import org.springframework.mail.javamail.JavaMailSenderImpl
import java.net.ConnectException
import java.net.UnknownHostException
import java.net.NoRouteToHostException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.UUID
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLHandshakeException

class SmtpReminderMailerTest {
    private val deliveryId = UUID.randomUUID()
    private val from = "avisos@example.org"
    private val address = "destino@example.org"
    private val title = "Revisión de mañana 📋"

    @Test
    fun `a retry keeps the delivery ID and the accepted message has only the intended reminder`() {
        val (temporary, first) = deliver("END", 451)
        val (accepted, second) = deliver("END", 250)
        val (_, other) = deliver("END", 250, UUID.randomUUID())

        assertEquals(MailOutcome.RETRYABLE, temporary)
        assertEquals(MailOutcome.ACCEPTED, accepted)
        assertEquals("<$deliveryId@taskflow.local>", second.messageID)
        assertEquals(first.messageID, second.messageID)
        assertNotEquals(other.messageID, second.messageID)
        assertEquals(from, second.from.single().toString())
        assertEquals(address, second.allRecipients.single().toString())
        assertEquals("TaskFlow · Recordatorio", second.subject)
        assertTrue(second.isMimeType("text/plain"))
        assertTrue(second.contentType.contains("UTF-8", ignoreCase = true))
        assertEquals("Tienes una tarea pendiente en TaskFlow.\n\n$title", second.content.toString().trimEnd().replace("\r\n", "\n"))
    }

    @Test
    fun `SMTP stays local to the trace and exposes only the classified delivery outcome`() = TraceRecorder().use { recorder ->
        recorder.telemetry.span("test", SpanKind.INTERNAL) {
            for (code in listOf(250, 451, 554, -1)) {
                val (_, message) = deliver("END", code, telemetry = recorder.telemetry)
                assertNull(message.getHeader("traceparent"))
                assertNull(message.getHeader("tracestate"))
                assertNull(message.getHeader("baggage"))
            }
        }
        val parent = recorder.spans.single { it.name == "test" }
        val spans = recorder.spans.filter { it.name == "taskflow.reminders.smtp" }
        assertEquals(listOf("accepted", "retryable", "rejected", "unknown"),
            spans.map { it.attributes[AttributeKey.stringKey("taskflow.result")] })
        assertTrue(spans.all { it.kind == SpanKind.CLIENT && it.traceId == parent.traceId && it.parentSpanId == parent.spanId })
        val exported = recorder.spans.toString() + recorder.logs.toString()
        assertTrue(listOf(from, address, title, deliveryId.toString()).none { exported.contains(it) })
    }

    @ParameterizedTest
    @CsvSource(
        "MAIL, 451, RETRYABLE",
        "MAIL, 550, REJECTED",
        "RCPT, 421, RETRYABLE",
        "RCPT, 450, RETRYABLE",
        "RCPT, 550, REJECTED",
        "DATA, 452, RETRYABLE",
        "END, 554, REJECTED",
        "END, -1, UNKNOWN",
    )
    fun `classifies explicit failures and never retries a disconnect after DATA`(step: String, code: Int, expected: MailOutcome) {
        assertEquals(expected, deliver(step, code).first)
    }

    @Test
    fun `a refused connection and a known connect timeout are safe to retry`() {
        assertEquals(MailOutcome.RETRYABLE, connectFailure(ConnectException()))
        assertEquals(MailOutcome.RETRYABLE, connectFailure(SocketTimeoutException()))
    }

    @Test
    fun `a DNS or routing failure is safe to retry only while establishing a connection`() {
        for (reason in listOf(UnknownHostException(), NoRouteToHostException())) {
            assertEquals(MailOutcome.RETRYABLE, connectFailure(reason))
            val ambiguous = MailSendException(mapOf(Any() to MessagingException("Lost response", reason)))
            assertEquals(MailOutcome.UNKNOWN, failingSender(ambiguous).send(deliveryId, address, title))
        }
    }

    @Test
    fun `configuration failures are not retried`() {
        assertEquals(MailOutcome.REJECTED, connectFailure(SSLHandshakeException("TLS failed")))
        assertEquals(MailOutcome.REJECTED, failingSender(MailAuthenticationException("Auth failed")).send(deliveryId, address, title))
    }

    @Test
    fun `an ambiguous timeout or free text is insufficient evidence to retry`() {
        val timeout = MailSendException(mapOf(Any() to MessagingException("No response", SocketTimeoutException())))
        assertEquals(MailOutcome.UNKNOWN, failingSender(timeout).send(deliveryId, address, title))
        assertEquals(MailOutcome.UNKNOWN, failingSender(MailSendException("451")).send(deliveryId, address, title))
    }

    @Test
    fun `evidence of partial delivery prevents retry even with a transient nested failure`() {
        val partial = SendFailedException("Partial", ConnectException(), arrayOf(InternetAddress(address)), null, null)
        val failure = MailSendException(mapOf(Any() to partial))
        assertEquals(MailOutcome.UNKNOWN, failingSender(failure).send(deliveryId, address, title))
    }

    @ParameterizedTest
    @ValueSource(strings = ["invalid", "a@example.org,b@example.org", "group:a@example.org,b@example.org;"])
    fun `an invalid recipient or a group never reaches SMTP`(recipient: String) {
        assertEquals(MailOutcome.REJECTED, failingSender().send(deliveryId, recipient, title))
    }

    private fun connectFailure(cause: Exception): MailOutcome {
        val connection = MailConnectException(SocketConnectException("Failed", cause, "localhost", 1025, 5000))
        val failure = MailSendException("Connection failed", connection, mapOf(Any() to connection))
        return failingSender(failure).send(deliveryId, address, title)
    }

    private fun failingSender(failure: MailException? = null) = SmtpReminderMailer(object : JavaMailSenderImpl() {
        override fun send(vararg mimeMessages: MimeMessage) {
            throw failure ?: AssertionError("Unexpected SMTP submission")
        }
    }, from)

    private fun deliver(step: String, code: Int, id: UUID = deliveryId, telemetry: Telemetry = Telemetry.disabled) =
        ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { server ->
            val sender = JavaMailSenderImpl().apply {
                host = server.inetAddress.hostAddress
                port = server.localPort
                javaMailProperties.setProperty("mail.smtp.localhost", "localhost")
                javaMailProperties.setProperty("mail.smtp.timeout", "3000")
                javaMailProperties.setProperty("mail.smtp.connectiontimeout", "3000")
            }
            val received = FutureTask { server.accept().use { it.exchange(step, code) } }
            Thread.startVirtualThread(received)
            val outcome = SmtpReminderMailer(sender, from, telemetry).send(id, address, title)
            outcome to sender.createMimeMessage(received.get(5, TimeUnit.SECONDS).byteInputStream())
        }

    // Exercise the actual Spring and Angus exception chains on a private, ephemeral loopback port.
    private fun Socket.exchange(step: String, code: Int): String {
        soTimeout = 3000
        val input = getInputStream().bufferedReader()
        val output = getOutputStream().bufferedWriter()
        fun reply(status: Int) {
            output.write("$status test\r\n")
            output.flush()
        }
        val message = StringBuilder()
        reply(220)
        while (true) {
            val command = input.readLine()?.substringBefore(' ') ?: break
            when (command) {
                step -> reply(code)
                "EHLO", "HELO", "MAIL", "RCPT", "RSET" -> reply(250)
                "DATA" -> {
                    reply(354)
                    while (true) {
                        val line = checkNotNull(input.readLine())
                        if (line == ".") break
                        message.append(line.removePrefix(".")).append("\r\n")
                    }
                    if (code == -1) break
                    reply(code)
                }
                "QUIT" -> {
                    reply(221)
                    break
                }
                else -> error("Unexpected SMTP command")
            }
        }
        return message.toString()
    }
}
