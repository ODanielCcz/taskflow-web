package com.danidev.taskflow.user.application.port.output

import java.util.UUID

fun interface ActiveUserLookup {
    fun version(id: UUID): Long?
}
