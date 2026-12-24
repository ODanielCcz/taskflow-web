package com.danidev.taskflow.notification.application.port.output

import com.danidev.taskflow.notification.domain.TaskMessage
import java.time.Instant
import java.util.UUID

interface NotificationSchedule {
    /** Commit the receipt and projection together, or roll both back. */
    fun once(message: TaskMessage, apply: () -> Unit)
    fun schedule(taskId: UUID, reminderId: UUID, dueAt: Instant, sequence: Long)
    fun cancel(reminderId: UUID)
    fun complete(taskId: UUID)
}
