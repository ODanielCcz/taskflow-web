package com.danidev.taskflow.task.application.port.output

import java.util.UUID

fun interface CurrentUser {
    fun id(): UUID
}
