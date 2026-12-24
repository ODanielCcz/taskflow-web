package com.danidev.taskflow.notification.application

import com.danidev.taskflow.notification.application.port.output.QueueMaintenance

data class QueueDepth(val queue: String, val state: String, val items: Long)

class MaintainQueues(private val queues: QueueMaintenance) {
    fun sample() = queues.depths()
    fun reminders() = queues.reminders(allowanceSeconds = 120)
    fun purge() = queues.purgeExpired()
}
