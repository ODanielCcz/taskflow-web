package com.danidev.taskflow.delivery.application.port.output

import java.util.UUID

fun interface RecipientAddress {
    fun verifiedAddress(userId: UUID): String?
}
