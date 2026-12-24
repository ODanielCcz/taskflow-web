package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.api.event.TaskMessage
import java.time.Duration
import java.util.UUID

data class Publication(val message: TaskMessage, val token: UUID, val attempt: Int)

interface TaskOutbox {
    fun claim(): Publication?
    fun acknowledge(publication: Publication): Boolean
    fun fail(publication: Publication, retryIn: Duration?): Boolean
}
