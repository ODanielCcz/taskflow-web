package com.danidev.taskflow.shared.application.port.output

import com.danidev.taskflow.shared.application.AccessEvent
import java.util.UUID

interface AttemptStore {
    /** Atomically count a request within the current one-minute window. */
    fun attempts(key: String): Int
    fun audit(actor: UUID?, event: AccessEvent)
}
