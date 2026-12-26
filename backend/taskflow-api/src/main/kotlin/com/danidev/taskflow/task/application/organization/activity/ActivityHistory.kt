package com.danidev.taskflow.task.application.organization.activity

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.query.InvalidPageException
import com.danidev.taskflow.task.application.query.validatePage
import java.util.UUID

class ActivityHistory(
    private val current: CurrentUser,
    private val reader: ActivityReader,
) {
    fun page(project: UUID?, task: UUID?, page: Int, size: Int, beforeId: Long? = null): ActivityPage {
        validatePage(page, size)
        if (beforeId != null && (beforeId <= 0 || page != 0)) {
            throw InvalidPageException("Usa beforeId positivo sin desplazamiento de página.")
        }
        val window = ActivityWindow(page.toLong() * size, size + 1, beforeId)
        val entries = reader.entries(current.id(), project, task, window)
        val items = entries.take(size)
        val more = entries.size > size
        return ActivityPage(items, more, if (more) items.last().id.toString() else null)
    }
}
