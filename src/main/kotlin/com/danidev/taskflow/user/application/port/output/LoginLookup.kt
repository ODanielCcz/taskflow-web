package com.danidev.taskflow.user.application.port.output

import java.util.UUID

class LoginCredentials(val id: UUID, val version: Long, val passwordHash: String)

fun interface LoginLookup {
    fun credentials(email: String): LoginCredentials?
}
