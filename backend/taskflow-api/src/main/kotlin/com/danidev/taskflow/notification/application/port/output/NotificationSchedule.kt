package com.danidev.taskflow.notification.application.port.output

import java.time.Instant
import java.util.UUID

interface NotificationSchedule {
    /** Commit the receipt and projection together, or roll both back. */
    fun once(eventId: UUID, apply: () -> Unit)
    fun schedule(taskId: UUID, reminderId: UUID, dueAt: Instant)
    fun cancel(reminderId: UUID)
    fun complete(taskId: UUID)
}
