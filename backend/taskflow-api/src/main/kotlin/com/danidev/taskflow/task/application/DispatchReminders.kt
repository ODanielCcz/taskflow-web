package com.danidev.taskflow.task.application

import com.danidev.taskflow.task.application.port.output.ReminderQueue

class DispatchReminders(private val queue: ReminderQueue) {
    fun execute() {
        repeat(50) {
            val id = queue.claim() ?: return
            queue.deliver(id)
        }
    }
}
