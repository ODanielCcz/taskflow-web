package com.danidev.taskflow.task.application

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.shared.domain.isIanaZone
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.port.output.ReminderRepository
import com.danidev.taskflow.task.domain.exception.InvalidPlan
import java.time.Clock
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.UUID

data class Reminder(
    val id: UUID,
    val taskId: UUID,
    val title: String,
    val remindAt: Instant,
    val due: Boolean,
    val emailStatus: String?,
)

class Reminders(
    private val actor: CurrentUser,
    private val store: ReminderRepository,
    private val clock: Clock,
) {
    fun list() = store.list(actor.id())

    fun schedule(task: UUID, localTime: LocalDateTime, timeZone: String) {
        if (!isIanaZone(timeZone)) throw InvalidPlan("Selecciona una zona horaria válida.")
        val zone = ZoneId.of(timeZone)
        val local = localTime.atZone(zone)
        if (local.toLocalDateTime() != localTime) {
            throw InvalidPlan("Esa hora no existe por el cambio de horario. Elige otra hora.")
        }
        if (localTime.year > 9999 || !local.toInstant().isAfter(clock.instant())) {
            throw InvalidPlan("Elige un momento futuro para el aviso.")
        }
        store.schedule(actor.id(), task, local.toInstant(), timeZone)
    }

    fun dismiss(id: UUID) {
        if (!store.dismiss(actor.id(), id)) throw TaskNotFoundException(id)
    }
}
