package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.application.Reminder
import java.time.Instant
import java.util.UUID

interface ReminderRepository {
    fun list(actor: UUID): List<Reminder>
    fun schedule(actor: UUID, task: UUID, at: Instant, zone: String)
    fun dismiss(actor: UUID, id: UUID): Boolean
}

fun interface ReminderMail {
    fun deliver(address: String, title: String): Boolean
}
