package com.danidev.taskflow.task.infrastructure.adapter.output

import com.danidev.taskflow.task.application.port.output.ReminderMail
import com.danidev.taskflow.task.infrastructure.adapter.output.persistence.ReminderOutbox
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.mail.MailException
import org.springframework.mail.SimpleMailMessage
import org.springframework.mail.javamail.JavaMailSender
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component

@Component
class ReminderDelivery(
    private val sender: JavaMailSender,
    @Value("\${taskflow.mail.from:no-reply@taskflow.local}") private val from: String,
) : ReminderMail {
    override fun deliver(address: String, title: String): Boolean = try {
        sender.send(SimpleMailMessage().apply {
            setFrom(from)
            setTo(address)
            setSubject("TaskFlow · Recordatorio")
            setText("Tienes una tarea pendiente en TaskFlow.\n\n$title")
        })
        true
    } catch (_: MailException) {
        LoggerFactory.getLogger(javaClass).warn("No se pudo entregar el recordatorio")
        false
    }
}

@Component
class ReminderWorker(private val outbox: ReminderOutbox) {
    @Scheduled(fixedDelayString = "\${taskflow.reminders.delay:30000}")
    fun notifyDue() {
        repeat(50) {
            val id = outbox.claim() ?: return
            outbox.deliver(id)
        }
    }
}
