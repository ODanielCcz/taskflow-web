package com.danidev.taskflow.user.api

import java.util.UUID

fun interface NotificationRecipient {
    fun emailFor(userId: UUID): String?
}
