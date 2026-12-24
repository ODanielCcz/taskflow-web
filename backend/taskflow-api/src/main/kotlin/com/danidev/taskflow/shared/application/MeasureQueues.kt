package com.danidev.taskflow.shared.application

import com.danidev.taskflow.shared.application.port.output.QueueDepthSource

data class QueueDepth(val queue: String, val state: String, val items: Long)

class MeasureQueues(private val sources: List<QueueDepthSource>) {
    fun execute(): List<QueueDepth> = sources.flatMap { it.depths() }
}
