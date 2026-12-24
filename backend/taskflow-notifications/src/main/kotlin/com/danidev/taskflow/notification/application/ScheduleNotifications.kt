package com.danidev.taskflow.notification.application

import com.danidev.taskflow.notification.application.port.output.NotificationSchedule
import com.danidev.taskflow.notification.domain.*

class ScheduleNotifications(private val store: NotificationSchedule) {
    fun accept(message: TaskMessage) {
        require(message.schemaVersion == 1 && message.sequence > 0)
        store.once(message) {
            when (val event = message.event) {
                is ReminderScheduled -> store.schedule(event.taskId, event.reminderId, event.dueAt, message.sequence)
                is ReminderCancelled -> store.cancel(event.reminderId)
                is TaskCompleted -> store.complete(event.taskId)
            }
        }
    }
}
