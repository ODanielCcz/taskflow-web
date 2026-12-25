package com.danidev.taskflow.task.infrastructure.configuration

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.Dashboard
import com.danidev.taskflow.task.application.Planning
import com.danidev.taskflow.task.application.port.output.DashboardReader
import com.danidev.taskflow.task.application.port.output.PlanningRepository
import com.danidev.taskflow.task.application.port.output.TaskCursors
import com.danidev.taskflow.task.infrastructure.adapter.output.security.SignedTaskCursors
import org.springframework.beans.factory.annotation.Value
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration

@Configuration(proxyBeanMethods = false)
class DashboardConfiguration {
    @Bean
    fun planning(actor: CurrentUser, repository: PlanningRepository) = Planning(actor, repository)

    @Bean
    fun taskCursors(@Value("\${taskflow.jwt.secret}") secret: String): TaskCursors = SignedTaskCursors(secret)

    @Bean
    fun dashboard(actor: CurrentUser, reader: DashboardReader, cursors: TaskCursors) =
        Dashboard(actor, reader, cursors)
}
