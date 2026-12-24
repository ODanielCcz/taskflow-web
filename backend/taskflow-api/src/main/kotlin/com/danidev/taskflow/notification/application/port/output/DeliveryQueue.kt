package com.danidev.taskflow.notification.application.port.output

import com.danidev.taskflow.notification.domain.DeliveryDecision
import com.danidev.taskflow.notification.domain.DeliveryState
import com.danidev.taskflow.notification.domain.Reservation

sealed interface StartDelivery {
    class Ready(val content: ReminderContent) : StartDelivery
    class Withheld(val result: DeliveryState) : StartDelivery
}

interface DeliveryQueue {
    /** Unconfirmed sends must never re-enter the queue. Expired rows have a separate cleanup budget. */
    fun recover(): Map<DeliveryState, Int>
    fun claim(): Reservation?

    /** Check the current recipient only after acquiring the locks. Commit before returning to the caller. */
    fun begin(reservation: Reservation, current: CurrentReminder): StartDelivery
    fun finish(reservation: Reservation, decision: DeliveryDecision): Boolean
}
