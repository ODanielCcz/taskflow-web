package com.danidev.taskflow.notification.domain

import java.time.Duration
import java.time.Instant
import java.util.UUID

data class Reservation(
    val id: UUID,
    val token: UUID,
    val attempt: Int,
    val dueAt: Instant,
    val taskId: UUID,
    val deliveryId: UUID,
) {
    fun afterTransientFailure(now: Instant): DeliveryDecision {
        val delay = when (attempt) {
            1 -> Duration.ofSeconds(30)
            2 -> Duration.ofMinutes(2)
            else -> return DeliveryDecision.FAILED
        }
        val deadline = dueAt.plus(Duration.ofMinutes(15))
        if (now.plus(delay).isAfter(deadline)) return DeliveryDecision.FAILED
        return DeliveryDecision.retry(delay)
    }
}

enum class DeliveryState { SENT, RETRY, FAILED, UNKNOWN, SKIPPED, DEFERRED, UNAVAILABLE, STALE }

@ConsistentCopyVisibility
data class DeliveryDecision private constructor(val state: DeliveryState, val delay: Duration? = null) {
    companion object {
        val SENT = DeliveryDecision(DeliveryState.SENT)
        val FAILED = DeliveryDecision(DeliveryState.FAILED)
        val UNKNOWN = DeliveryDecision(DeliveryState.UNKNOWN)
        fun retry(delay: Duration) = DeliveryDecision(DeliveryState.RETRY, delay)
    }
}
