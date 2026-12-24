package com.danidev.taskflow.notification.application.port.output

import com.danidev.taskflow.notification.application.ReminderWindow
import com.danidev.taskflow.notification.application.QueueDepth

interface QueueMaintenance {
    fun depths(): List<QueueDepth>
    fun reminders(allowanceSeconds: Long): ReminderWindow
    fun purgeExpired()
}
