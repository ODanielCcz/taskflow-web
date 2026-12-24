package com.danidev.taskflow.task.domain

import com.danidev.taskflow.task.domain.exception.BlankTaskTitleException
import com.danidev.taskflow.task.domain.exception.InvalidTaskText
import com.danidev.taskflow.task.domain.exception.TaskTitleTooLongException

private const val MAX_TITLE_LENGTH = 150

internal fun validateTaskText(value: String?) {
    if (value?.contains('\u0000') == true) throw InvalidTaskText()
}

internal fun validateTaskTitle(title: String) {
    validateTaskText(title)
    if (title.isBlank()) throw BlankTaskTitleException()
    if (title.length > MAX_TITLE_LENGTH) throw TaskTitleTooLongException(MAX_TITLE_LENGTH)
}
