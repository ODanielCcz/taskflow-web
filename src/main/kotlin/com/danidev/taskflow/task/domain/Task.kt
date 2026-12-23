package com.danidev.taskflow.task.domain

import com.danidev.taskflow.task.domain.exception.BlankTaskTitleException
import com.danidev.taskflow.task.domain.exception.TaskAlreadyCompletedException
import com.danidev.taskflow.task.domain.exception.TaskTitleTooLongException
import java.time.Instant
import java.util.UUID

class Task private constructor(
    val id: UUID,
    val ownerId: UUID,
    title: String,
    description: String?,
    val createdAt: Instant,
    status: TaskStatus,
) {
    var title: String = title
        private set

    var description: String? = description
        private set

    var status: TaskStatus = status
        private set

    init {
        validateText(description)
        validateTitle(title)
    }

    constructor(
        id: UUID,
        ownerId: UUID,
        title: String,
        description: String?,
        createdAt: Instant,
    ) : this(
        id = id,
        ownerId = ownerId,
        title = title,
        description = description,
        createdAt = createdAt,
        status = TaskStatus.PENDING
    )

    fun rename(newTitle: String) {
        validateTitle(newTitle)
        title = newTitle
    }

    fun changeDescription(newDescription: String?) {
        validateText(newDescription)
        description = newDescription
    }

    fun complete() {
        if (status == TaskStatus.COMPLETED) {
            throw TaskAlreadyCompletedException(id)
        }

        status = TaskStatus.COMPLETED
    }

    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is Task) return false

        return id == other.id
    }

    override fun hashCode(): Int = id.hashCode()

    private fun validateText(value: String?) {
        if (value?.contains('\u0000') == true) throw com.danidev.taskflow.task.domain.exception.InvalidTaskText()
    }

    private fun validateTitle(title: String) {
        validateText(title)
        if (title.isBlank()) {
            throw BlankTaskTitleException()
        }

        if (title.length > MAX_TITLE_LENGTH) {
            throw TaskTitleTooLongException(MAX_TITLE_LENGTH)
        }
    }

    companion object {
        private const val MAX_TITLE_LENGTH = 150

        internal fun restore(
            id: UUID,
            ownerId: UUID,
            title: String,
            description: String?,
            createdAt: Instant,
            status: TaskStatus,
        ): Task = Task(
            id = id,
            ownerId = ownerId,
            title = title,
            description = description,
            createdAt = createdAt,
            status = status,
        )
    }

}
