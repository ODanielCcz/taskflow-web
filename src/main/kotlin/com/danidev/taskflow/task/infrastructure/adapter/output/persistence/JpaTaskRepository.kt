package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.port.output.TaskRepository
import com.danidev.taskflow.task.domain.Task
import com.danidev.taskflow.task.domain.TaskStatus
import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.EntityManager
import jakarta.persistence.EnumType
import jakarta.persistence.Enumerated
import jakarta.persistence.Id
import jakarta.persistence.LockModeType
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.Lock
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.Repository
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional

// --------------------------------------------------
// ENTIDAD DE PERSISTENCIA
// --------------------------------------------------

@Entity
@Table(name = "tasks")
@org.hibernate.annotations.SQLRestriction("deleted_at IS NULL")
open class TaskRow(

    @Id
    open var id: UUID = UUID.randomUUID(),

    @Column(name = "owner_id", nullable = false, updatable = false)
    open var ownerId: UUID,

    open var title: String = "",

    open var description: String? = null,

    @Enumerated(EnumType.STRING)
    open var status: TaskStatus = TaskStatus.PENDING,

    @Column(name = "created_at")
    open var createdAt: Instant = Instant.EPOCH,

) {

    protected constructor() : this(ownerId = UUID(0, 0))

    fun domain(): Task {
        return Task.restore(
            id = id,
            ownerId = ownerId,
            title = title,
            description = description,
            createdAt = createdAt,
            status = status,
        )
    }
}

// --------------------------------------------------
// SPRING DATA JPA
// --------------------------------------------------

interface TaskRows : Repository<TaskRow, UUID> {

    fun findByIdAndOwnerId(id: UUID, ownerId: UUID): TaskRow?

    fun findAllByOwnerId(ownerId: UUID): List<TaskRow>

    fun findByOwnerIdOrderByCreatedAtDescIdAsc(
        ownerId: UUID,
        page: Pageable,
    ): List<TaskRow>

    fun findByOwnerIdAndStatusOrderByCreatedAtDescIdAsc(
        ownerId: UUID,
        status: TaskStatus,
        page: Pageable,
    ): List<TaskRow>

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select t from TaskRow t where t.id = ?1 and t.ownerId = ?2")
    fun lockTask(id: UUID, ownerId: UUID): TaskRow?

    @Modifying
    @Query("UPDATE tasks SET deleted_at=now() WHERE id=?1 AND owner_id=?2 AND deleted_at IS NULL", nativeQuery = true)
    fun removeTask(id: UUID, ownerId: UUID): Int
}

// --------------------------------------------------
// ADAPTADOR DE PERSISTENCIA
// --------------------------------------------------

@Component
class JpaTaskRepository(
    private val rows: TaskRows,
    private val entityManager: EntityManager,
) : TaskRepository {

    override fun findById(id: UUID, ownerId: UUID): Task? {
        return rows.findByIdAndOwnerId(id, ownerId)
            ?.domain()
    }

    override fun findAll(ownerId: UUID): List<Task> {
        return rows.findAllByOwnerId(ownerId)
            .map { it.domain() }
    }

    override fun search(
        ownerId: UUID,
        status: TaskStatus?,
        page: Int,
        size: Int,
    ): List<Task> {

        val pageable = PageRequest.of(page, size)

        val result = if (status == null) {
            rows.findByOwnerIdOrderByCreatedAtDescIdAsc(
                ownerId,
                pageable,
            )
        } else {
            rows.findByOwnerIdAndStatusOrderByCreatedAtDescIdAsc(
                ownerId,
                status,
                pageable,
            )
        }

        return result.map { it.domain() }
    }

    @Transactional
    override fun save(task: Task) {
        val existing = rows.lockTask(task.id, task.ownerId)
        if (existing != null) {
            existing.applyChanges(task)
            return
        }
        // Persist only. A duplicate ID must never merge a different owner's row.
        val row = TaskRow(
            id = task.id,
            ownerId = task.ownerId,
            title = task.title,
            description = task.description,
            status = task.status,
            createdAt = task.createdAt,
        )

        entityManager.persist(row)
    }

    @Transactional
    override fun update(id: UUID, ownerId: UUID, change: (Task) -> Unit) {

        val row = rows.lockTask(id, ownerId)
            ?: throw TaskNotFoundException(id)

        val task = row.domain()

        change(task)

        row.applyChanges(task)
    }

    private fun TaskRow.applyChanges(task: Task) {
        title = task.title
        description = task.description
        status = task.status
    }

    @Transactional
    override fun deleteById(id: UUID, ownerId: UUID): Boolean {
        return rows.removeTask(id, ownerId) == 1
    }
}