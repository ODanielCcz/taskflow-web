package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.application.Details
import java.util.UUID

interface PlanningRepository {
    fun details(owner: UUID, id: UUID): Details
    fun restore(owner: UUID, id: UUID)
    fun add(owner: UUID, id: UUID, title: String): UUID
    fun check(owner: UUID, id: UUID, item: UUID, done: Boolean)
    fun remove(owner: UUID, id: UUID, item: UUID)
}
