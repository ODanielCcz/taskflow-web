package com.danidev.taskflow.shared.application.port.output

import java.util.UUID

fun interface CurrentUser {
    fun id(): UUID
}
