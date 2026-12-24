package com.danidev.taskflow.notification.infrastructure.configuration

import com.danidev.taskflow.notification.application.DispatchReminders
import com.danidev.taskflow.notification.application.ScheduleNotifications
import com.danidev.taskflow.notification.application.port.output.*
import com.danidev.taskflow.task.api.ReminderLookup
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import java.time.Clock

@Configuration(proxyBeanMethods = false)
class NotificationConfiguration {
    @Bean
    fun scheduleNotifications(schedule: NotificationSchedule, reminders: ReminderLookup) =
        ScheduleNotifications(schedule, reminders)

    @Bean
    fun dispatchReminders(
        queue: DeliveryQueue,
        current: CurrentReminder,
        mailer: ReminderMailer,
        metrics: DeliveryMetrics,
        clock: Clock,
    ) = DispatchReminders(queue, current, mailer, metrics, clock)
}
