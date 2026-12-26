package com.danidev.taskflow.notification.application

import com.danidev.taskflow.notification.application.port.output.ReceiptOutbox
import com.danidev.taskflow.notification.application.port.output.ReceiptSender
import com.danidev.taskflow.shared.application.OutboxBackoff

enum class ReceiptOutcome { ACCEPTED, RETRY, REJECTED }

class PublishReceipts(private val outbox: ReceiptOutbox, private val sender: ReceiptSender) {
    fun execute(observe: (ReceiptOutcome) -> Unit) {
        repeat(100) {
            val item = outbox.claim() ?: return
            val outcome = sender.send(item.receipt)
            val applied = when (outcome) {
                ReceiptOutcome.ACCEPTED -> outbox.acknowledge(item)
                ReceiptOutcome.REJECTED -> outbox.fail(item, null)
                ReceiptOutcome.RETRY -> outbox.fail(item, OutboxBackoff.delay(item.attempt, item.token))
            }
            if (applied) observe(outcome)
            if (outcome == ReceiptOutcome.RETRY) return
        }
    }
}
