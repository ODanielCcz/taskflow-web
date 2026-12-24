package com.danidev.taskflow.delivery.application

import com.danidev.taskflow.delivery.application.port.output.RecipientAddress
import com.danidev.taskflow.task.api.DeliveryRequest
import com.danidev.taskflow.task.api.Receipt
import com.danidev.taskflow.task.api.ReminderLookup
import com.danidev.taskflow.task.api.ReminderReceipts
import java.util.UUID

sealed interface Authorization {
    class Ready(val address: String, val title: String) : Authorization
    data object Defer : Authorization
    data object Stop : Authorization
}

class ReminderDelivery(
    private val reminders: ReminderLookup,
    private val receipts: ReminderReceipts,
    private val recipients: RecipientAddress,
) {
    fun authorize(request: DeliveryRequest): Authorization = receipts.withOpenDelivery(request) {
        val target = reminders.current(request.reminderId) ?: return@withOpenDelivery Authorization.Stop
        if (!target.due) return@withOpenDelivery Authorization.Defer
        val address = recipients.verifiedAddress(target.userId) ?: return@withOpenDelivery Authorization.Defer
        if (!receipts.claim(request)) return@withOpenDelivery Authorization.Stop
        Authorization.Ready(address, target.title)
    } ?: Authorization.Stop

    fun record(reminderId: UUID, deliveryId: UUID, result: Receipt) =
        receipts.resolve(reminderId, deliveryId, result)
}
