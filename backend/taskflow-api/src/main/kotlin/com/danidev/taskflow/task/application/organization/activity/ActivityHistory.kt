package com.danidev.taskflow.task.application.organization.activity

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.query.validatePage
import java.util.UUID

class ActivityHistory(
    private val current: CurrentUser,
    private val reader: ActivityReader,
) {
    fun page(project: UUID?, task: UUID?, page: Int, size: Int): ActivityPage {
        validatePage(page, size)
        val entries = reader.entries(current.id(), project, task, page.toLong() * size, size + 1)
        return ActivityPage(entries.take(size), entries.size > size)
    }
}
