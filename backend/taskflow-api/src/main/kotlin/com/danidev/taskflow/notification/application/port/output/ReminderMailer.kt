package com.danidev.taskflow.notification.application.port.output

import java.util.UUID

fun interface ReminderMailer {
    fun send(deliveryId: UUID, address: String, title: String): MailOutcome
}

enum class MailOutcome { ACCEPTED, RETRYABLE, REJECTED, UNKNOWN }
