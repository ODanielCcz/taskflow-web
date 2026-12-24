package com.danidev.taskflow.task.api

import com.danidev.taskflow.task.api.event.ReminderScheduled
import java.util.UUID

data class ReminderTarget(val userId: UUID, val title: String)

interface ReminderLookup {
    /** True only for the current version, including a reminder whose due date is still in the future. */
    fun isPending(event: ReminderScheduled): Boolean
    fun eligible(reminderId: UUID): ReminderTarget?
}
