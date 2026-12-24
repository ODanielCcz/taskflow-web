package com.danidev.taskflow.task.domain

import com.danidev.taskflow.task.api.event.TaskCompleted
import com.danidev.taskflow.task.domain.exception.TaskAlreadyCompletedException
import java.time.Instant
import java.util.UUID

class Task private constructor(
    val id: UUID,
    val ownerId: UUID,
    title: String,
    description: String?,
    val createdAt: Instant,
    status: TaskStatus,
    plan: Plan,
    val version: Long,
    anchor: Int?,
) {
    var monthlyAnchor: Int? = anchor ?: plan.anchor()
        private set

    var plan = plan.normalized()
        private set

    var title: String = title
        private set

    var description: String? = description
        private set

    var status: TaskStatus = status
        private set

    init {
        validateTaskText(description)
        validateTaskTitle(title)
    }

    constructor(
        id: UUID,
        ownerId: UUID,
        title: String,
        description: String?,
        createdAt: Instant,
        plan: Plan = Plan(),
    ) : this(
        id = id,
        ownerId = ownerId,
        title = title,
        description = description,
        createdAt = createdAt,
        status = TaskStatus.PENDING,
        plan = plan,
        version = 1,
        anchor = null,
    )

    fun rename(newTitle: String) {
        validateTaskTitle(newTitle)
        title = newTitle
    }

    fun changeDescription(newDescription: String?) {
        validateTaskText(newDescription)
        description = newDescription
    }

    fun changePlan(newPlan: Plan) {
        val normalized = newPlan.normalized()
        if (plan.dueDate != normalized.dueDate || plan.recurrence != normalized.recurrence) {
            monthlyAnchor = normalized.anchor()
        }
        plan = normalized
    }

    fun complete(): TaskCompleted {
        if (status == TaskStatus.COMPLETED) {
            throw TaskAlreadyCompletedException(id)
        }

        status = TaskStatus.COMPLETED
        return TaskCompleted(id)
    }

    /** A short month clips the date, but does not move the requested day for the next month. */
    fun nextOccurrence(now: Instant): Task? {
        check(status == TaskStatus.COMPLETED)
        val repeat = plan.recurrence ?: return null
        val date = requireNotNull(plan.dueDate)
        val next = when (repeat) {
            Recurrence.DAILY -> date.plusDays(1)
            Recurrence.WEEKLY -> date.plusWeeks(1)
            Recurrence.MONTHLY -> date.plusMonths(1).let {
                it.withDayOfMonth(minOf(requireNotNull(monthlyAnchor), it.lengthOfMonth()))
            }
        }
        if (next.year > 9999) return null
        return Task(
            UUID.randomUUID(), ownerId, title, description, now, TaskStatus.PENDING,
            plan.copy(dueDate = next), 1, monthlyAnchor,
        )
    }

    private fun Plan.anchor() = dueDate?.dayOfMonth?.takeIf { recurrence == Recurrence.MONTHLY }

    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is Task) return false

        return id == other.id
    }

    override fun hashCode(): Int = id.hashCode()

    companion object {
        internal fun restore(
            id: UUID,
            ownerId: UUID,
            title: String,
            description: String?,
            createdAt: Instant,
            status: TaskStatus,
            plan: Plan,
            version: Long = 1,
            anchor: Int? = null,
        ): Task = Task(
            id = id,
            ownerId = ownerId,
            title = title,
            description = description,
            createdAt = createdAt,
            status = status,
            plan = plan,
            version = version,
            anchor = anchor,
        )
    }
}
