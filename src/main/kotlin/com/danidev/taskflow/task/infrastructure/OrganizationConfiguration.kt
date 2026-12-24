package com.danidev.taskflow.task.infrastructure

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.organization.*
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration

@Configuration(proxyBeanMethods = false)
class OrganizationConfiguration {
    @Bean
    fun organizationSession(actor: CurrentUser, tx: OrganizationTransaction) = OrganizationSession(actor, tx)

    @Bean
    fun organization(
        session: OrganizationSession,
        projects: ProjectRepository,
        tags: TagRepository,
        activity: ActivityReader,
    ) = Organization(session, projects, tags, activity)

    @Bean
    fun collaboration(session: OrganizationSession, access: CollaborationRepository) = Collaboration(session, access)
}
