package com.danidev.taskflow.notification.application.port.output

import com.danidev.taskflow.notification.domain.DeliveryDecision
import com.danidev.taskflow.notification.domain.DeliveryState
import com.danidev.taskflow.notification.domain.Reservation

interface DeliveryQueue {
    /** Unconfirmed sends must never re-enter the queue. Expired rows have a separate cleanup budget. */
    fun recover(): Map<DeliveryState, Int>
    fun claim(): Reservation?
    fun begin(reservation: Reservation): Boolean
    fun withhold(reservation: Reservation, permission: Authorization): DeliveryState
    fun finish(reservation: Reservation, decision: DeliveryDecision): Boolean
}
