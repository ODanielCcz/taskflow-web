package com.danidev.taskflow.user.api

import java.util.UUID

fun interface ActiveUserLookup {
    fun version(id: UUID): Long?
}
