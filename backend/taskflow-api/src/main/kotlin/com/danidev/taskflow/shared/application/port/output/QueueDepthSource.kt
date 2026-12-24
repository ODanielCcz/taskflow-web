package com.danidev.taskflow.shared.application.port.output

import com.danidev.taskflow.shared.application.QueueDepth

fun interface QueueDepthSource {
    fun depths(): List<QueueDepth>
}
