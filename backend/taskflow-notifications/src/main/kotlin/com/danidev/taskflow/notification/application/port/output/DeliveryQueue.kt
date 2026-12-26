package com.danidev.taskflow.notification.application.port.output

import com.danidev.taskflow.notification.domain.DeliveryDecision
import com.danidev.taskflow.notification.domain.DeliveryState
import com.danidev.taskflow.notification.domain.Reservation
import java.time.Duration
import java.time.Instant

data class DeliveryClaim(val reservation: Reservation, val traceParent: String? = null)

/** Null consent preserves the last confirmed value during an outage. */
enum class DeliveryHold(val retryAfter: Duration?, val permissionDeferred: Boolean?, val result: DeliveryState) {
    UNAVAILABLE(Duration.ofSeconds(5), null, DeliveryState.UNAVAILABLE),
    WAIT_FOR_PERMISSION(Duration.ofMinutes(1), true, DeliveryState.DEFERRED),
    PERMISSION_WITHDRAWN(null, true, DeliveryState.SKIPPED),
    STOP(null, false, DeliveryState.SKIPPED),
}

interface DeliveryQueue {
    /** Unconfirmed sends must never re-enter the queue. Expired rows have a separate cleanup budget. */
    fun recover(): Map<DeliveryState, Int>
    fun claim(): DeliveryClaim?
    fun begin(reservation: Reservation): Boolean
    fun withhold(reservation: Reservation, decision: DeliveryHold): DeliveryState
    /** Only SENT carries the instant at which the worker observed SMTP acceptance. */
    fun finish(reservation: Reservation, decision: DeliveryDecision, smtpAcceptedAt: Instant?): Boolean
}
