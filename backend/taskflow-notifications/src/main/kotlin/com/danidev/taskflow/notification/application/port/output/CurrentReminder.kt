package com.danidev.taskflow.notification.application.port.output

import com.danidev.taskflow.notification.domain.Reservation

sealed interface Authorization {
    // Do not persist this content, cache it between attempts or expose it through toString().
    class Ready(val address: String, val title: String) : Authorization
    data object Defer : Authorization
    data object Stop : Authorization
    data object Unavailable : Authorization
}

fun interface CurrentReminder {
    fun authorize(reservation: Reservation): Authorization
}
