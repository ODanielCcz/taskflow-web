package com.danidev.taskflow.task.infrastructure.configuration

import com.danidev.taskflow.task.application.PublishTaskEvents
import com.danidev.taskflow.task.application.port.output.TaskEventPublisher
import com.danidev.taskflow.task.application.port.output.TaskOutbox
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration

@Configuration(proxyBeanMethods = false)
class TaskEventConfiguration {
    @Bean
    fun publishTaskEvents(outbox: TaskOutbox, publisher: TaskEventPublisher) = PublishTaskEvents(outbox, publisher)
}
