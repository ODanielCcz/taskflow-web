package com.danidev.taskflow.notification.application.port.output

import com.danidev.taskflow.notification.application.ReceiptOutcome
import java.time.Duration
import java.util.UUID

enum class ReceiptResult { SENT, FAILED, OMITTED }
data class Receipt(
    val reminderId: UUID,
    val deliveryId: UUID,
    val result: ReceiptResult,
    val traceParent: String? = null,
)
data class PendingReceipt(val receipt: Receipt, val token: UUID, val attempt: Int)

fun interface ReceiptSender {
    fun send(receipt: Receipt): ReceiptOutcome
}

interface ReceiptOutbox {
    fun claim(): PendingReceipt?
    fun acknowledge(item: PendingReceipt): Boolean
    fun fail(item: PendingReceipt, retryIn: Duration?): Boolean
}
