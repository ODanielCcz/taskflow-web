package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.TaskCapabilities
import com.danidev.taskflow.task.application.TaskSummary
import com.danidev.taskflow.task.application.result.TaskResult
import com.danidev.taskflow.task.domain.Plan
import com.danidev.taskflow.task.domain.Task
import com.danidev.taskflow.task.domain.TaskStatus
import java.util.UUID
import org.mapstruct.Mapper
import org.mapstruct.Mapping
import org.mapstruct.ReportingPolicy
import org.mapstruct.factory.Mappers

@Mapper(unmappedTargetPolicy = ReportingPolicy.ERROR)
interface TaskProjectionMapper {
    fun result(task: Task, capabilities: TaskCapabilities): TaskResult

    @Mapping(target = ".", source = "plan")
    fun summary(
        id: UUID,
        title: String,
        description: String?,
        status: TaskStatus,
        plan: Plan,
        version: Long,
        capabilities: TaskCapabilities,
    ): TaskSummary

    companion object {
        val instance: TaskProjectionMapper = Mappers.getMapper(TaskProjectionMapper::class.java)
    }
}
