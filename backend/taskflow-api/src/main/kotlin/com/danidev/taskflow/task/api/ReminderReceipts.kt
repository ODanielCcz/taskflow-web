package com.danidev.taskflow.task.api

import java.time.Instant
import java.util.UUID

data class DeliveryRequest(val reminderId: UUID, val taskId: UUID, val dueAt: Instant, val deliveryId: UUID)

/** Owner of the user-visible emailStatus projection. */
interface ReminderReceipts {
    /** Runs the authorization checks while the current reminder is locked. Returns null for obsolete requests. */
    fun <T : Any> withOpenDelivery(request: DeliveryRequest, check: () -> T): T?
    fun claim(request: DeliveryRequest): Boolean
    fun resolve(reminderId: UUID, deliveryId: UUID, result: Receipt)
}

enum class Receipt { SENT, FAILED, OMITTED }
