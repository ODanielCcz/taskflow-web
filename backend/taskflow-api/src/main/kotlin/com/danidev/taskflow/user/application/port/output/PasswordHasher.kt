package com.danidev.taskflow.user.application.port.output

interface PasswordHasher {

    fun hash(raw: String): String

    fun matches(
        raw: String,
        hash: String,
    ): Boolean
}