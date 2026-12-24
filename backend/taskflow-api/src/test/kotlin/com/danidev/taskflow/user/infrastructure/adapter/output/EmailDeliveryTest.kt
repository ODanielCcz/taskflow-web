package com.danidev.taskflow.user.infrastructure.adapter.output

import com.danidev.taskflow.testing.SmtpFixture
import com.danidev.taskflow.testing.TlsFixture
import com.danidev.taskflow.user.application.port.output.Purpose
import jakarta.mail.Session
import jakarta.mail.internet.MimeMessage
import java.nio.file.Path
import java.util.Properties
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
class EmailDeliveryTest {
    private lateinit var tls: TlsFixture
    private val address = "recipient@example.org"
    private val code = UUID.randomUUID().toString()

    @BeforeAll
    fun setup(@TempDir directory: Path) {
        tls = TlsFixture(directory)
    }

    private fun deliver(app: ApplicationContext, purpose: Purpose) {
        EmailDelivery(app, app.getBeanProvider(JavaMailSender::class.java), "sender@example.org")
            .deliver(Delivery(address, purpose, code))
    }

    @Test
    fun `verification and reset use the authenticated encrypted channel`() {
        for (purpose in Purpose.entries) {
            val probe = SmtpFixture(tls)
            probe.submit { deliver(it, purpose) }
            assertEquals(listOf("EHLO", "STARTTLS", "EHLO", "AUTH", "MAIL", "RCPT", "DATA"), probe.commands.take(7))
            val mail = MimeMessage(Session.getInstance(Properties()), requireNotNull(probe.message).byteInputStream())
            assertEquals(address, mail.allRecipients.single().toString())
            assertTrue(code in mail.content.toString())
            assertTrue((if (purpose == Purpose.RESET) "Restablecer" else "Verificar") in mail.subject)
        }
    }

    @Test
    fun `verification credentials and codes stay private if the TLS peer cannot be verified`(output: CapturedOutput) {
        for ((host, ca) in listOf("127.0.0.1" to tls.otherCa, "localhost" to tls.ca)) {
            val probe = SmtpFixture(tls, rejectCertificate = true)
            probe.submit(host, ca) { deliver(it, Purpose.VERIFY) }
            assertEquals(listOf("EHLO", "STARTTLS"), probe.commands)
            assertNull(probe.message)
            for (secret in listOf(probe.password, address, code, "SSLHandshakeException", "MailSendException")) {
                assertFalse(secret in output.all)
            }
        }
    }

    @Test
    fun `an anonymous TLS relay cannot receive a code when AUTH is required`() {
        val probe = SmtpFixture(tls, offerAuth = false)
        probe.submit { deliver(it, Purpose.RESET) }
        assertEquals(listOf("EHLO", "STARTTLS", "EHLO"), probe.commands.filterNot { it == "QUIT" })
        assertNull(probe.message)
    }

    @Test
    fun `an authentication failure never discloses the server response credential address or code`(output: CapturedOutput) {
        val probe = SmtpFixture(tls)
        val invalid = UUID.randomUUID().toString()
        probe.submit(credential = invalid) { deliver(it, Purpose.RESET) }
        assertEquals(listOf("EHLO", "STARTTLS", "EHLO", "AUTH"), probe.commands.filterNot { it == "QUIT" })
        assertNull(probe.message)
        for (secret in listOf(invalid, address, code, "private-rejection", "MailAuthenticationException")) {
            assertFalse(secret in output.all)
        }
    }
}
