package com.danidev.taskflow.notification.infrastructure.adapter.output.mail

import com.danidev.taskflow.notification.application.port.output.MailOutcome
import com.danidev.taskflow.notification.application.port.output.ReminderMailer
import com.danidev.taskflow.transport.telemetry.Telemetry
import io.opentelemetry.api.trace.SpanKind
import jakarta.mail.Message
import jakarta.mail.MessagingException
import jakarta.mail.NoSuchProviderException
import jakarta.mail.SendFailedException
import jakarta.mail.internet.InternetAddress
import org.eclipse.angus.mail.smtp.SMTPAddressFailedException
import org.eclipse.angus.mail.smtp.SMTPSendFailedException
import org.eclipse.angus.mail.smtp.SMTPSenderFailedException
import org.eclipse.angus.mail.util.MailConnectException
import org.springframework.beans.factory.annotation.Value
import org.springframework.mail.MailAuthenticationException
import org.springframework.mail.MailException
import org.springframework.mail.MailParseException
import org.springframework.mail.MailPreparationException
import org.springframework.mail.MailSendException
import org.springframework.mail.javamail.JavaMailSender
import org.springframework.stereotype.Component
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.UUID
import javax.net.ssl.SSLHandshakeException

@Component
class SmtpReminderMailer(
    private val sender: JavaMailSender,
    @Value("\${taskflow.mail.from:no-reply@taskflow.local}") private val from: String,
    private val telemetry: Telemetry = Telemetry.disabled,
) : ReminderMailer {
    override fun send(deliveryId: UUID, address: String, title: String): MailOutcome =
        telemetry.span("taskflow.reminders.smtp", SpanKind.CLIENT) {
            submit(deliveryId, address, title).also { Telemetry.result(it.name.lowercase()) }
        }

    private fun submit(deliveryId: UUID, address: String, title: String): MailOutcome {
        return try {
            val recipient = InternetAddress(address, true)
            val origin = InternetAddress(from, true)
            if (recipient.isGroup || origin.isGroup) return MailOutcome.REJECTED
            val message = sender.createMimeMessage()
            message.setFrom(origin)
            message.setRecipient(Message.RecipientType.TO, recipient)
            message.setSubject("TaskFlow · Recordatorio", "UTF-8")
            message.setText("Tienes una tarea pendiente en TaskFlow.\n\n$title", "UTF-8")
            message.setHeader("Message-ID", "<$deliveryId@taskflow.local>")
            sender.send(message)
            MailOutcome.ACCEPTED
        } catch (_: MessagingException) {
            // MIME preparation failed before Spring could submit the message.
            MailOutcome.REJECTED
        } catch (failure: MailException) {
            classify(failure)
        }
    }

    private tailrec fun classify(failure: Throwable?): MailOutcome {
        if (failure is SendFailedException && !failure.validSentAddresses.isNullOrEmpty()) return MailOutcome.UNKNOWN
        return when (failure) {
            null -> MailOutcome.UNKNOWN
            is MailAuthenticationException, is MailParseException, is MailPreparationException,
            is NoSuchProviderException, is SSLHandshakeException -> MailOutcome.REJECTED
            is ConnectException -> MailOutcome.RETRYABLE
            is MailConnectException -> when (failure.cause) {
                is SocketTimeoutException, is UnknownHostException, is NoRouteToHostException -> MailOutcome.RETRYABLE
                else -> classify(failure.cause)
            }
            is SMTPAddressFailedException -> response(failure.returnCode)
            is SMTPSenderFailedException -> response(failure.returnCode)
            is SMTPSendFailedException -> response(failure.returnCode)
            // Spring keeps a per-message send failure separately from the transport's close failure.
            is MailSendException -> classify(failure.messageExceptions.singleOrNull() ?: failure.cause)
            else -> classify(failure.cause)
        }
    }

    private fun response(code: Int) = when (code) {
        in 400..499 -> MailOutcome.RETRYABLE
        in 500..599 -> MailOutcome.REJECTED
        else -> MailOutcome.UNKNOWN
    }
}
