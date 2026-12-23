package com.danidev.taskflow.task.infrastructure

import com.danidev.taskflow.task.application.Dashboard
import com.danidev.taskflow.task.application.DashboardReader
import com.danidev.taskflow.task.application.port.output.CurrentUser
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration

@Configuration(proxyBeanMethods = false)
class DashboardConfiguration {
    @Bean
    fun dashboard(actor: CurrentUser, reader: DashboardReader) = Dashboard(actor, reader)
}
