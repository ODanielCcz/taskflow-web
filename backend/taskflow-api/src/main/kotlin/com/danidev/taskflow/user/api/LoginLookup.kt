package com.danidev.taskflow.user.api

import java.util.UUID

class LoginCredentials(val id: UUID, val version: Long, val passwordHash: String)

fun interface LoginLookup {
    fun credentials(email: String): LoginCredentials?
}
