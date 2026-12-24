package com.danidev.taskflow.notification.application

import com.danidev.taskflow.notification.application.port.output.QueueMaintenance

data class QueueDepth(val queue: String, val state: String, val items: Long)

class MaintainQueues(private val queues: QueueMaintenance) {
    fun sample() = queues.depths()
    fun purge() = queues.purgeExpired()
}
