package com.danidev.taskflow.notification.infrastructure.adapter.input.scheduling

import com.danidev.taskflow.notification.application.DispatchReminders
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component

@Component
@ConditionalOnProperty(name = ["taskflow.reminders.enabled"], havingValue = "true", matchIfMissing = true)
class ReminderWorker(private val dispatch: DispatchReminders) {
    @Scheduled(fixedDelayString = "\${taskflow.reminders.delay:30000}")
    fun notifyDue() = dispatch.execute()
}
