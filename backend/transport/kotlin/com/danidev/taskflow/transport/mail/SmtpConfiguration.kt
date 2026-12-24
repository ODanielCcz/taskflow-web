package com.danidev.taskflow.transport.mail

import jakarta.mail.Provider
import java.nio.file.Files
import java.nio.file.Path
import java.security.cert.X509Certificate
import org.springframework.beans.factory.annotation.Value
import org.springframework.boot.mail.autoconfigure.MailProperties
import org.springframework.boot.ssl.SslBundles
import org.springframework.context.annotation.Configuration
import org.springframework.context.annotation.Lazy
import org.springframework.mail.javamail.JavaMailSenderImpl

@Configuration(proxyBeanMethods = false)
@Lazy(false)
internal class SmtpConfiguration(
    mail: MailProperties,
    bundles: SslBundles,
    sender: JavaMailSenderImpl,
    @Value("\${spring.ssl.bundle.pem.taskflow-smtp.truststore.certificate}") ca: String,
) {
    init {
        val settings = mail.properties
        val tls = settings.getValue("mail.smtp.starttls.enable").toBooleanStrict()
        val auth = settings.getValue("mail.smtp.auth").toBooleanStrict()
        require(!settings["mail.debug"].toBoolean()) { "SMTP session debugging is disabled" }
        require(settings["mail.smtp.starttls.required"] == tls.toString()) { "STARTTLS cannot be optional" }
        require(mail.protocol == "smtp" && !mail.ssl.isEnabled && !settings["mail.smtp.ssl.enable"].toBoolean())
        require(mail.ssl.bundle == "taskflow-smtp" && settings["mail.smtp.ssl.checkserveridentity"] == "true")
        require("mail.smtp.ssl.trust" !in settings && settings["mail.smtp.socketFactory.fallback"] == "false")
        if (auth) {
            require(tls && !mail.username.isNullOrBlank() && !mail.password.isNullOrBlank()) {
                "SMTP AUTH requires STARTTLS and both credentials"
            }
            sender.session.setProvider(
                Provider(Provider.Type.TRANSPORT, "smtp", AuthenticatedSmtpTransport::class.java.name, "TaskFlow", null),
            )
        } else {
            // Jakarta Mail may attempt AUTH if a username and password are supplied.
            require(mail.username.isNullOrEmpty() && mail.password.isNullOrEmpty()) { "SMTP credentials require AUTH" }
        }
        require(tls || localMailpit(mail)) { "Only local Mailpit supports plaintext SMTP" }
        if (ca.isNotEmpty()) {
            require(tls && Path.of(ca).isAbsolute && Files.isRegularFile(Path.of(ca))) {
                "TASKFLOW_SMTP_CA requires STARTTLS and a local CA file"
            }
            val trust = requireNotNull(bundles.getBundle("taskflow-smtp").stores.trustStore)
            val certificate = trust.getCertificate(trust.aliases().toList().single()) as X509Certificate
            require(certificate.basicConstraints >= 0 && certificate.keyUsage?.get(5) != false) {
                "TASKFLOW_SMTP_CA must contain a CA certificate"
            }
            certificate.checkValidity()
        }
    }

    private fun localMailpit(mail: MailProperties) = when (mail.host) {
        "localhost", "127.0.0.1", "::1", "[::1]" -> true
        "mail", "bench-mail" -> mail.port == 1025
        else -> false
    }
}
