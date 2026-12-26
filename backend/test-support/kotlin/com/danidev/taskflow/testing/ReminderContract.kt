package com.danidev.taskflow.testing

import java.time.Instant
import java.util.UUID

/** Wire examples only. Neither service can import the other's production classes. */
class ReminderContract(reminder: UUID, task: UUID, delivery: UUID, due: Instant) {
    private val base = "/internal/v1/reminders/$reminder"
    val authorize = "$base/authorize"
    val receipt = "$base/receipt"
    val request = """{"deliveryId":"$delivery","taskId":"$task","dueAt":"$due"}"""
    val sent = """{"deliveryId":"$delivery","result":"SENT"}"""
    val stop = """{"decision":"STOP"}"""
    val defer = """{"decision":"DEFER"}"""
    fun ready(address: String) = """{"decision":"READY","address":"$address","title":"Riego"}"""
}
