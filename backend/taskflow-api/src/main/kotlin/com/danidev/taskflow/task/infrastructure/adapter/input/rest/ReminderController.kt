package com.danidev.taskflow.task.infrastructure.adapter.input.rest

import com.danidev.taskflow.task.application.Reminders
import org.springframework.http.HttpStatus.NO_CONTENT
import org.springframework.web.bind.annotation.*
import java.time.LocalDateTime
import java.util.UUID

@RestController
@RequestMapping("/api/tasks")
class ReminderController(private val reminders: Reminders) {
    data class Schedule(val localTime: LocalDateTime, val timeZone: String)

    @GetMapping("/reminders")
    fun list() = reminders.list()

    @PutMapping("/{id}/reminder")
    @ResponseStatus(NO_CONTENT)
    fun schedule(@PathVariable id: UUID, @RequestBody body: Schedule) =
        reminders.schedule(id, body.localTime, body.timeZone)

    @DeleteMapping("/reminders/{id}")
    @ResponseStatus(NO_CONTENT)
    fun dismiss(@PathVariable id: UUID) = reminders.dismiss(id)
}
