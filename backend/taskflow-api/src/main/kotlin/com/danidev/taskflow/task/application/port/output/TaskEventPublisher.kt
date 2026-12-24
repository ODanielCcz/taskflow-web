package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.api.event.TaskMessage

/** A successful return confirms that the broker durably accepted and routed this event. */
fun interface TaskEventPublisher {
    fun publish(message: TaskMessage)
}
