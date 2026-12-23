package com.danidev.taskflow.task.application

import com.danidev.taskflow.task.domain.TaskStatus
import java.time.LocalDate
import java.util.UUID

enum class Priority { LOW, NORMAL, HIGH }

data class Plan(
    val priority: Priority = Priority.NORMAL,
    val dueDate: LocalDate? = null,
    val category: String? = null,
    val tags: Set<String> = emptySet(),
)
data class Filter(
    val q: String = "",
    val priority: Priority? = null,
    val category: String? = null,
    val tag: String? = null,
    val dueBefore: LocalDate? = null,
    val status: TaskStatus? = null,
    val page: Int = 0,
    val size: Int = 20,
    val agenda: LocalDate? = null,
    val after: LocalDate? = null,
    val on: LocalDate? = null,
)
data class Subtask(val id: UUID, val title: String, val done: Boolean)
data class Details(val plan: Plan, val subtasks: List<Subtask>)

interface Planning {
    fun details(id: UUID): Details
    fun update(id: UUID, plan: Plan)
    fun search(filter: Filter, trash: Boolean): List<Map<String, Any?>>
    fun stats(): Map<String, Any?>
    fun restore(id: UUID)
    fun add(id: UUID, title: String): UUID
    fun change(id: UUID, item: UUID, done: Boolean?)
}
