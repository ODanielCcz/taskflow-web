package com.danidev.taskflow.task.infrastructure.configuration

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.organization.OrganizationSession
import com.danidev.taskflow.task.application.organization.OrganizationTransaction
import com.danidev.taskflow.task.application.organization.activity.ActivityHistory
import com.danidev.taskflow.task.application.organization.activity.ActivityReader
import com.danidev.taskflow.task.application.organization.collaboration.Collaboration
import com.danidev.taskflow.task.application.organization.collaboration.CollaborationRepository
import com.danidev.taskflow.task.application.organization.projects.ProjectRepository
import com.danidev.taskflow.task.application.organization.projects.Projects
import com.danidev.taskflow.task.application.organization.tags.TagRepository
import com.danidev.taskflow.task.application.organization.tags.Tags
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration

@Configuration(proxyBeanMethods = false)
class OrganizationConfiguration {
    @Bean
    fun organizationSession(actor: CurrentUser, tx: OrganizationTransaction) = OrganizationSession(actor, tx)

    @Bean
    fun projects(session: OrganizationSession, repository: ProjectRepository) = Projects(session, repository)

    @Bean
    fun tags(session: OrganizationSession, repository: TagRepository) = Tags(session, repository)

    @Bean
    fun activityHistory(actor: CurrentUser, reader: ActivityReader) = ActivityHistory(actor, reader)

    @Bean
    fun collaboration(session: OrganizationSession, access: CollaborationRepository) = Collaboration(session, access)
}
