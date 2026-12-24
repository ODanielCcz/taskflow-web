package com.danidev.taskflow.shared.application

import com.danidev.taskflow.shared.application.port.output.AttemptStore
import java.util.UUID

enum class AccessEvent { LOGIN_OK, LOGIN_DENIED, CONFIRM_THROTTLED, CONFIRM_DENIED }

class AccessAttempts(private val store: AttemptStore, private val authLimit: Int) {
    fun allowAuthentication(addressKey: String) = store.attempts(addressKey) <= authLimit

    fun recordLogin(actor: UUID?, accepted: Boolean): AccessEvent {
        val event = if (accepted) AccessEvent.LOGIN_OK else AccessEvent.LOGIN_DENIED
        store.audit(actor, event)
        return event
    }

    fun allowConfirmation(actor: UUID): Boolean {
        if (store.attempts("confirm:$actor") <= 10) return true
        store.audit(actor, AccessEvent.CONFIRM_THROTTLED)
        return false
    }

    fun confirmationDenied(actor: UUID) = store.audit(actor, AccessEvent.CONFIRM_DENIED)
}
