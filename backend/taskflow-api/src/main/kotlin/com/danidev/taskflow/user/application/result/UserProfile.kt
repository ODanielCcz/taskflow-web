package com.danidev.taskflow.user.application.result

import java.util.UUID

data class UserProfile(
    val id: UUID,
    val name: String,
)