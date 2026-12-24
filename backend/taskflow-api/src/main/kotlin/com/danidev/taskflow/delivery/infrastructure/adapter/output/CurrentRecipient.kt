package com.danidev.taskflow.delivery.infrastructure.adapter.output

import com.danidev.taskflow.delivery.application.port.output.RecipientAddress
import com.danidev.taskflow.user.api.NotificationRecipient
import org.springframework.stereotype.Component
import java.util.UUID

@Component
class CurrentRecipient(private val recipients: NotificationRecipient) : RecipientAddress {
    override fun verifiedAddress(userId: UUID) = recipients.emailFor(userId)
}
