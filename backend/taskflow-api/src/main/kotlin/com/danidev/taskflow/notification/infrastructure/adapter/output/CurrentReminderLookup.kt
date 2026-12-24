package com.danidev.taskflow.notification.infrastructure.adapter.output

import com.danidev.taskflow.notification.application.port.output.CurrentReminder
import com.danidev.taskflow.notification.application.port.output.ReminderContent
import com.danidev.taskflow.task.api.ReminderLookup
import com.danidev.taskflow.user.api.NotificationRecipient
import org.springframework.stereotype.Component
import java.util.UUID

@Component
class CurrentReminderLookup(
    private val reminders: ReminderLookup,
    private val recipients: NotificationRecipient,
) : CurrentReminder {
    override fun lookup(reminderId: UUID): ReminderContent? {
        val target = reminders.eligible(reminderId) ?: return null
        val address = recipients.emailFor(target.userId) ?: return null
        return ReminderContent(address, target.title)
    }
}
