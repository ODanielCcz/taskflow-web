package com.danidev.taskflow.task.application.organization

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import java.util.UUID

class OrganizationMissing : RuntimeException("El elemento no está disponible para esta cuenta.")
class OrganizationConflict(message: String, cause: Throwable? = null) : RuntimeException(message, cause)

internal fun requireChange(changed: Boolean) {
    if (!changed) throw OrganizationMissing()
}

interface OrganizationTransaction {
    fun <T : Any> run(actor: UUID, work: () -> T): T
}

class OrganizationSession(
    private val current: CurrentUser,
    private val transaction: OrganizationTransaction,
) {
    val actor: UUID get() = current.id()

    fun <T : Any> write(operation: (UUID) -> T): T {
        val id = actor
        return transaction.run(id) { operation(id) }
    }
}
