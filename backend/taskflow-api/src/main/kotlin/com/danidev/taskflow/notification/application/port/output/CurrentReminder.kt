package com.danidev.taskflow.notification.application.port.output

import java.util.UUID

/** Ephemeral content, never persisted in the delivery table. */
class ReminderContent(val address: String, val title: String)

fun interface CurrentReminder {
    fun lookup(reminderId: UUID): ReminderContent?
}
