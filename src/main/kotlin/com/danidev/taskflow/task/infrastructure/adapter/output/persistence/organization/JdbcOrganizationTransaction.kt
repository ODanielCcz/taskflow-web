package com.danidev.taskflow.task.infrastructure.adapter.output.persistence.organization

import com.danidev.taskflow.task.application.organization.OrganizationConflict
import com.danidev.taskflow.task.application.organization.OrganizationTransaction
import com.danidev.taskflow.task.infrastructure.adapter.output.persistence.recordActor
import org.springframework.dao.DuplicateKeyException
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import java.util.UUID

@Component
class JdbcOrganizationTransaction(private val db: JdbcTemplate) : OrganizationTransaction {
    @Transactional
    override fun <T : Any> run(actor: UUID, work: () -> T): T {
        db.recordActor(actor)
        return try {
            work()
        } catch (e: DuplicateKeyException) {
            throw OrganizationConflict("Ya existe un elemento con ese nombre o una asociación equivalente.", e)
        }
    }
}
