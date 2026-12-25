package com.danidev.taskflow.task.application

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.port.output.PlanningRepository
import com.danidev.taskflow.task.domain.Plan
import com.danidev.taskflow.task.domain.validateTaskTitle
import java.util.UUID

data class Subtask(val id: UUID, val title: String, val done: Boolean)
data class Details(val plan: Plan, val subtasks: List<Subtask>, val task: TaskSummary)

class Planning(private val actor: CurrentUser, private val repository: PlanningRepository) {
    fun details(id: UUID) = repository.details(actor.id(), id)
    fun restore(id: UUID) = repository.restore(actor.id(), id)
    fun check(id: UUID, item: UUID, done: Boolean) = repository.check(actor.id(), id, item, done)
    fun remove(id: UUID, item: UUID) = repository.remove(actor.id(), id, item)

    fun add(id: UUID, title: String): UUID {
        val text = title.trim()
        validateTaskTitle(text)
        return repository.add(actor.id(), id, text)
    }
}
