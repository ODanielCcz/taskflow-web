package com.danidev.taskflow.notification.application

import com.danidev.taskflow.notification.application.port.output.ReceiptOutbox
import com.danidev.taskflow.notification.application.port.output.ReceiptSender

enum class ReceiptOutcome { ACCEPTED, RETRY, REJECTED }

class PublishReceipts(private val outbox: ReceiptOutbox, private val sender: ReceiptSender) {
    fun execute(observe: (ReceiptOutcome) -> Unit) {
        repeat(100) {
            val item = outbox.claim() ?: return
            val outcome = sender.send(item.receipt)
            if (outbox.complete(item, outcome)) observe(outcome)
            if (outcome == ReceiptOutcome.RETRY) return
        }
    }
}
