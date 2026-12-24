package com.danidev.taskflow.notification.infrastructure.adapter.output.mail

import com.danidev.taskflow.notification.application.port.output.MailOutcome
import com.danidev.taskflow.testing.SmtpFixture
import com.danidev.taskflow.testing.TlsFixture
import java.nio.file.Path
import java.util.UUID
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestInstance
import org.junit.jupiter.api.extension.ExtendWith
import org.junit.jupiter.api.io.TempDir
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import org.springframework.context.ApplicationContext
import org.springframework.mail.javamail.JavaMailSender

@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@ExtendWith(OutputCaptureExtension::class)
class SmtpReminderMailerTlsTest {
    private lateinit var tls: TlsFixture
    private val id = UUID.randomUUID()

    @BeforeAll
    fun setup(@TempDir directory: Path) {
        tls = TlsFixture(directory)
    }

    private fun deliver(app: ApplicationContext) =
        SmtpReminderMailer(app.getBean(JavaMailSender::class.java), "sender@example.org")
            .send(id, "recipient@example.org", "private-title")

    @Test
    fun `an authenticated reminder is accepted only after STARTTLS and a final response`() {
        for (disconnect in listOf(false, true)) {
            val probe = SmtpFixture(tls, dropAfterData = disconnect)
            var outcome: MailOutcome? = null
            probe.submit { outcome = deliver(it) }
            assertEquals(if (disconnect) MailOutcome.UNKNOWN else MailOutcome.ACCEPTED, outcome)
            assertEquals(listOf("EHLO", "STARTTLS", "EHLO", "AUTH", "MAIL", "RCPT", "DATA"), probe.commands.take(7))
            assertTrue("<$id@taskflow.local>" in requireNotNull(probe.message))
        }
    }

    @Test
    fun `neither an unknown CA nor a mismatched SAN receives credentials or a reminder`() {
        for ((host, ca) in listOf("127.0.0.1" to tls.otherCa, "127.0.0.1" to null, "localhost" to tls.ca)) {
            val probe = SmtpFixture(tls, rejectCertificate = true)
            var outcome: MailOutcome? = null
            probe.submit(host, ca) { outcome = deliver(it) }
            assertEquals(listOf("EHLO", "STARTTLS"), probe.commands)
            assertNull(probe.message)
            assertEquals(MailOutcome.REJECTED, outcome)
        }
    }

    @Test
    fun `a server omitting STARTTLS never receives credentials or a reminder`() {
        val probe = SmtpFixture(tls, offerTls = false)
        probe.submit { assertNotEquals(MailOutcome.ACCEPTED, deliver(it)) }
        assertEquals(listOf("EHLO"), probe.commands.filterNot { it == "QUIT" })
        assertNull(probe.message)
    }

    @Test
    fun `an anonymous TLS relay is rejected before MAIL unless AUTH is explicitly disabled`() {
        val required = SmtpFixture(tls, offerAuth = false)
        var outcome: MailOutcome? = null
        required.submit { outcome = deliver(it) }
        assertEquals(listOf("EHLO", "STARTTLS", "EHLO"), required.commands.filterNot { it == "QUIT" })
        assertNull(required.message)
        assertEquals(MailOutcome.REJECTED, outcome)

        val optional = SmtpFixture(tls, offerAuth = false)
        optional.submit(credential = null) { outcome = deliver(it) }
        assertEquals(listOf("EHLO", "STARTTLS", "EHLO", "MAIL", "RCPT", "DATA"), optional.commands.take(6))
        assertEquals(MailOutcome.ACCEPTED, outcome)
    }

    @Test
    fun `invalid credentials are rejected before the envelope without logging server details`(output: CapturedOutput) {
        val probe = SmtpFixture(tls)
        val invalid = UUID.randomUUID().toString()
        probe.submit(credential = invalid) { assertEquals(MailOutcome.REJECTED, deliver(it)) }
        assertEquals(listOf("EHLO", "STARTTLS", "EHLO", "AUTH"), probe.commands.filterNot { it == "QUIT" })
        assertNull(probe.message)
        for (secret in listOf(invalid, "recipient@example.org", "private-title", "private-rejection", "MailAuthenticationException")) {
            assertFalse(secret in output.all)
        }
    }
}
