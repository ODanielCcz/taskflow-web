package com.danidev.taskflow.transport.mail

import com.danidev.taskflow.testing.TlsFixture
import com.danidev.taskflow.testing.smtpApplication
import java.nio.file.Path
import java.security.cert.CertificateFactory
import java.util.UUID
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocketFactory
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.boot.ssl.SslBundles
import org.springframework.mail.javamail.JavaMailSenderImpl

class SmtpConfigurationTest {
    @Test
    fun `STARTTLS checks server identity and uses public roots when the CA is absent`() {
        smtpApplication("SMTP_HOST=smtp.example.org", "SMTP_TLS=true").run { app ->
            assertNull(app.startupFailure)
            val settings = app.getBean(JavaMailSenderImpl::class.java).javaMailProperties
            assertEquals("true", settings["mail.smtp.starttls.enable"])
            assertEquals("true", settings["mail.smtp.starttls.required"])
            assertEquals("true", settings["mail.smtp.ssl.checkserveridentity"])
            assertEquals("false", settings["mail.smtp.socketFactory.fallback"])
            assertNotEquals("true", settings["mail.smtp.ssl.enable"])
            assertNull(settings["mail.smtp.ssl.trust"])
            assertNull(app.getBean(SslBundles::class.java).getBundle("taskflow-smtp").stores.trustStore)
        }
    }

    @Test
    fun `SMTP trust comes only from its supplied CA without changing process trust`(@TempDir directory: Path) {
        val fixture = TlsFixture(directory)
        val original = SSLContext.getDefault()
        smtpApplication("SMTP_TLS=true", "TASKFLOW_SMTP_CA=${fixture.ca}", "TASKFLOW_INTERNAL_CA=${fixture.otherCa}").run { app ->
            assertNull(app.startupFailure)
            val settings = app.getBean(JavaMailSenderImpl::class.java).javaMailProperties
            assertInstanceOf(SSLSocketFactory::class.java, settings["mail.smtp.ssl.socketFactory"])
            val store = requireNotNull(app.getBean(SslBundles::class.java).getBundle("taskflow-smtp").stores.trustStore)
            val expected = fixture.ca.toFile().inputStream().use { CertificateFactory.getInstance("X.509").generateCertificate(it) }
            assertEquals(1, store.size())
            assertEquals(expected, store.getCertificate(store.aliases().nextElement()))
            assertSame(original, SSLContext.getDefault())
        }
        for (path in listOf(fixture.leaf, directory.resolve("missing.pem"))) {
            smtpApplication("SMTP_TLS=true", "TASKFLOW_SMTP_CA=$path").run { assertNotNull(it.startupFailure) }
        }
        smtpApplication("SMTP_TLS=false", "TASKFLOW_SMTP_CA=${fixture.ca}").run { assertNotNull(it.startupFailure) }
    }

    @Test
    fun `plaintext is limited to unauthenticated local mail capture`() {
        for (host in listOf("127.0.0.1", "localhost", "mail", "bench-mail")) {
            smtpApplication("SMTP_HOST=$host", "SMTP_TLS=false", "SMTP_AUTH=false").run { app ->
                assertNull(app.startupFailure)
                val settings = app.getBean(JavaMailSenderImpl::class.java).javaMailProperties
                assertEquals("false", settings["mail.smtp.auth"])
                assertEquals("false", settings["mail.smtp.starttls.enable"])
            }
        }
        smtpApplication("SMTP_HOST=smtp.example.org", "SMTP_TLS=false").run { assertNotNull(it.startupFailure) }
        smtpApplication("SMTP_HOST=mail", "SMTP_PORT=587", "SMTP_TLS=false").run { assertNotNull(it.startupFailure) }
    }

    @Test
    fun `unsafe combinations fail startup without revealing credentials`() {
        val secret = UUID.randomUUID().toString()
        for (settings in listOf(
            listOf("SMTP_AUTH=true", "SMTP_TLS=false", "SMTP_USER=service", "SMTP_PASSWORD=$secret"),
            listOf("SMTP_AUTH=false", "SMTP_TLS=false", "SMTP_USER=service", "SMTP_PASSWORD=$secret"),
            listOf("SMTP_AUTH=false", "SMTP_TLS=true", "SMTP_PASSWORD=$secret"),
            listOf("SMTP_AUTH=true", "SMTP_TLS=true", "SMTP_USER=service"),
            listOf("SMTP_AUTH=true", "SMTP_TLS=true", "SMTP_PASSWORD=$secret"),
            listOf("SMTP_AUTH=mistyped"),
            listOf("SMTP_TLS=mistyped"),
            listOf("SMTP_TLS=true", "spring.mail.properties.mail.smtp.starttls.required=false"),
            listOf("SMTP_TLS=true", "spring.mail.properties.mail.smtp.ssl.trust=*"),
            listOf("SMTP_TLS=true", "spring.mail.properties.mail.debug=true"),
            listOf("SMTP_TLS=true", "spring.mail.properties.mail.smtp.ssl.enable=true"),
        )) {
            smtpApplication(*settings.toTypedArray()).run { app ->
                val failure = requireNotNull(app.startupFailure)
                assertFalse(secret in failure.stackTraceToString())
            }
        }
    }
}
