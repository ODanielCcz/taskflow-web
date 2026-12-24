package com.danidev.taskflow.task.infrastructure.configuration

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.Reminders
import com.danidev.taskflow.task.application.port.output.ReminderRepository
import com.danidev.taskflow.task.application.port.output.TaskRepository
import com.danidev.taskflow.task.application.service.ChangeTaskDescriptionService
import com.danidev.taskflow.task.application.service.CompleteTaskService
import com.danidev.taskflow.task.application.service.CreateTaskService
import com.danidev.taskflow.task.application.service.DeleteTaskService
import com.danidev.taskflow.task.application.service.EditTaskService
import com.danidev.taskflow.task.application.service.FindTaskByIdService
import com.danidev.taskflow.task.application.service.ListTasksService
import com.danidev.taskflow.task.application.service.RenameTaskService
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import java.time.Clock
import java.util.UUID

@Configuration(proxyBeanMethods = false)
class TaskConfiguration {
    @Bean
    fun reminders(actor: CurrentUser, repository: ReminderRepository, clock: Clock) =
        Reminders(actor, repository, clock)

    @Bean
    fun create(
        repository: TaskRepository,
        currentUser: CurrentUser,
        clock: Clock,
    ): CreateTaskService {
        return CreateTaskService(
            taskRepository = repository,
            currentUser = currentUser,
            clock = clock,
            generateId = UUID::randomUUID,
        )
    }

    @Bean
    fun find(
        repository: TaskRepository,
        currentUser: CurrentUser,
    ): FindTaskByIdService {
        return FindTaskByIdService(repository, currentUser)
    }

    @Bean
    fun list(
        repository: TaskRepository,
        currentUser: CurrentUser,
    ): ListTasksService {
        return ListTasksService(repository, currentUser)
    }

    @Bean
    fun edit(repository: TaskRepository, currentUser: CurrentUser) = EditTaskService(repository, currentUser)

    @Bean
    fun rename(
        repository: TaskRepository,
        currentUser: CurrentUser,
    ): RenameTaskService {
        return RenameTaskService(repository, currentUser)
    }

    @Bean
    fun describe(
        repository: TaskRepository,
        currentUser: CurrentUser,
    ): ChangeTaskDescriptionService {
        return ChangeTaskDescriptionService(repository, currentUser)
    }

    @Bean
    fun complete(
        repository: TaskRepository,
        currentUser: CurrentUser,
        clock: Clock,
    ): CompleteTaskService {
        return CompleteTaskService(repository, currentUser, clock)
    }

    @Bean
    fun delete(
        repository: TaskRepository,
        currentUser: CurrentUser,
    ): DeleteTaskService {
        return DeleteTaskService(repository, currentUser)
    }
}
