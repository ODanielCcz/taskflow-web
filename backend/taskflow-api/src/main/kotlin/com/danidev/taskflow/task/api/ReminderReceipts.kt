package com.danidev.taskflow.task.api

import java.util.UUID

/** Owner of the user-visible emailStatus projection. */
interface ReminderReceipts {
    fun start(reminderId: UUID, retry: Boolean): Boolean
    fun resolve(reminderId: UUID, result: Receipt)
}

enum class Receipt { SENT, FAILED, OMITTED }
