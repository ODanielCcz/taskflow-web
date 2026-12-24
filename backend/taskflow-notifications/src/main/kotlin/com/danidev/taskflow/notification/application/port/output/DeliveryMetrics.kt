package com.danidev.taskflow.notification.application.port.output

import com.danidev.taskflow.notification.domain.DeliveryState

interface DeliveryMetrics {
    fun observe(parent: String?, attempt: () -> DeliveryState): DeliveryState = attempt()
    fun result(state: DeliveryState, count: Int = 1)
    fun duration(result: MailOutcome, nanos: Long)
}
