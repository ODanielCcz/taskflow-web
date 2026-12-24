package com.danidev.taskflow.notification.application.port.output

import com.danidev.taskflow.notification.application.QueueDepth

interface QueueMaintenance {
    fun depths(): List<QueueDepth>
    fun purgeExpired()
}
