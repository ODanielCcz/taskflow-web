package com.danidev.taskflow.task.application.port.output

import com.danidev.taskflow.task.application.query.PagePosition
import com.danidev.taskflow.task.application.query.TaskPageQuery

interface TaskCursors {
    fun encode(query: TaskPageQuery, position: PagePosition): String
    fun decode(query: TaskPageQuery, cursor: String): PagePosition
}
