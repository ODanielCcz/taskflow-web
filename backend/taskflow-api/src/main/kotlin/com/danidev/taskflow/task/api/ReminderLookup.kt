package com.danidev.taskflow.task.api

import java.util.UUID

data class ReminderTarget(val userId: UUID, val title: String, val due: Boolean)

fun interface ReminderLookup {
    /** A missing, inaccessible or expired reminder has no target. */
    fun current(reminderId: UUID): ReminderTarget?
}
