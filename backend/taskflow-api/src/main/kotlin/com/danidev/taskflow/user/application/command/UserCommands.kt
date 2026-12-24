package com.danidev.taskflow.user.application.command

import java.util.UUID

class RegisterUserCommand(
    val name: String,
    val email: String,
    val password: String,
)

class RenameUserCommand(
    val id: UUID,
    val name: String,
    val currentPassword: String,
)