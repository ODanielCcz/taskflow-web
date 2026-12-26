package com.danidev.taskflow.task.application.query

import com.danidev.taskflow.task.domain.TaskStatus

class InvalidPageException(
    message: String = "page >= 0, size entre 1 y 100 y desplazamiento válido",
) : IllegalArgumentException(message)

data class ListTasksQuery(
    val status: TaskStatus? = null,
    val page: Int = 0,
    val size: Int = 20,
) {

    init {
        validatePage(page, size)
    }
}

internal fun validatePage(page: Int, size: Int) {
    if (page < 0 || size !in 1..100 || page.toLong() * size > Int.MAX_VALUE) {
        throw InvalidPageException()
    }
}
