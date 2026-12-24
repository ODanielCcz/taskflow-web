package com.danidev.taskflow.notification.application

import com.danidev.taskflow.notification.application.port.output.NotificationSchedule
import com.danidev.taskflow.task.api.ReminderLookup
import com.danidev.taskflow.task.api.event.ReminderCancelled
import com.danidev.taskflow.task.api.event.ReminderScheduled
import com.danidev.taskflow.task.api.event.TaskCompleted
import com.danidev.taskflow.task.api.event.TaskEventConsumer
import com.danidev.taskflow.task.api.event.TaskMessage

class ScheduleNotifications(
    private val store: NotificationSchedule,
    private val reminders: ReminderLookup,
) : TaskEventConsumer {
    override fun accept(message: TaskMessage) {
        require(message.schemaVersion == 1)
        store.once(message.id) {
            when (val event = message.event) {
                is ReminderScheduled -> {
                    // A failed schedule may be replayed after a newer cancellation was processed.
                    if (reminders.isPending(event)) store.schedule(event.taskId, event.reminderId, event.dueAt)
                }
                is ReminderCancelled -> store.cancel(event.reminderId)
                is TaskCompleted -> store.complete(event.taskId)
            }
        }
    }
}
