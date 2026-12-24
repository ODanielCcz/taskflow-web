package com.danidev.taskflow.task.infrastructure.adapter.input.scheduling

import com.danidev.taskflow.task.application.DispatchReminders
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component

@Component
class ReminderWorker(private val dispatch: DispatchReminders) {
    @Scheduled(fixedDelayString = "\${taskflow.reminders.delay:30000}")
    fun notifyDue() = dispatch.execute()
}
