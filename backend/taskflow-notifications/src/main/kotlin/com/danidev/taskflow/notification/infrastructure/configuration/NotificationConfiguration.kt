package com.danidev.taskflow.notification.infrastructure.configuration

import com.danidev.taskflow.notification.application.*
import com.danidev.taskflow.notification.application.port.output.*
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.scheduling.annotation.EnableScheduling
import java.time.Clock

@Configuration(proxyBeanMethods = false)
@EnableScheduling
class NotificationConfiguration {
    @Bean
    fun scheduleNotifications(schedule: NotificationSchedule) = ScheduleNotifications(schedule)

    @Bean
    fun dispatchReminders(
        queue: DeliveryQueue,
        current: CurrentReminder,
        mailer: ReminderMailer,
        metrics: DeliveryMetrics,
    ) = DispatchReminders(queue, current, mailer, metrics, Clock.systemUTC())

    @Bean
    fun publishReceipts(outbox: ReceiptOutbox, sender: ReceiptSender) = PublishReceipts(outbox, sender)

    @Bean
    fun maintainQueues(maintenance: QueueMaintenance) = MaintainQueues(maintenance)
}
