package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.application.LiveSignal
import java.util.UUID

data class UserChange(val recipient: UUID, val signal: LiveSignal)

fun interface ChangeFeed {
    /** Returns only after the source is listening for committed changes. */
    fun open(): ChangeStream
}

interface ChangeStream : AutoCloseable {
    /** Block for a bounded interval. An empty batch is a timeout. */
    fun receive(): List<UserChange>
}
