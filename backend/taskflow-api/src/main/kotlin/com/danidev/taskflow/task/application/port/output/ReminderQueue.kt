package com.danidev.taskflow.task.application.port.output

import java.util.UUID

interface ReminderQueue {
    fun claim(): UUID?
    fun deliver(id: UUID)
}
