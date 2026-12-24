package com.danidev.taskflow.user.infrastructure.adapter.output

import com.danidev.taskflow.user.application.port.output.AccountMail
import com.danidev.taskflow.user.application.port.output.Purpose
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.ObjectProvider
import org.springframework.beans.factory.annotation.Value
import org.springframework.context.ApplicationEventPublisher
import org.springframework.mail.SimpleMailMessage
import org.springframework.mail.javamail.JavaMailSender
import org.springframework.scheduling.annotation.Async
import org.springframework.stereotype.Component
import org.springframework.transaction.event.TransactionalEventListener

class Delivery(val address: String, val purpose: Purpose, val code: String)

@Component
class EmailDelivery(
    private val events: ApplicationEventPublisher,
    private val sender: ObjectProvider<JavaMailSender>,
    @Value("\${taskflow.mail.from:no-reply@taskflow.local}") private val from: String,
) : AccountMail {
    override fun send(email: String, purpose: Purpose, code: String) {
        events.publishEvent(Delivery(email, purpose, code))
    }

    @Async
    @TransactionalEventListener
    fun deliver(message: Delivery) {
        val subject = if (message.purpose == Purpose.RESET) "Restablecer contraseña" else "Verificar correo"
        try {
            sender.getObject().send(SimpleMailMessage().apply {
                setFrom(from)
                setTo(message.address)
                setSubject("TaskFlow · " + subject)
                setText("Código de un solo uso válido durante 15 minutos\n" + message.code)
            })
        } catch (_: org.springframework.mail.MailException) {
            LoggerFactory.getLogger(javaClass).error("No se pudo entregar el correo de TaskFlow")
        } catch (_: org.springframework.beans.factory.NoSuchBeanDefinitionException) {
            LoggerFactory.getLogger(javaClass).warn("SMTP sin configurar")
        }
    }
}
