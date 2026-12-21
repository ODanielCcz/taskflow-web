package com.danidev.taskflow.user.infrastructure.adapter.output.persistence

import com.danidev.taskflow.user.application.port.output.ActiveUserLookup
import com.danidev.taskflow.user.application.port.output.UserRepository
import com.danidev.taskflow.user.domain.Email
import com.danidev.taskflow.user.domain.User
import com.danidev.taskflow.user.domain.UserStatus
import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.EnumType
import jakarta.persistence.Enumerated
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "users")
open class UserRow(

    @Id
    open var id: UUID = UUID.randomUUID(),

    open var name: String = "",

    open var email: String = "",

    @Column(name = "password_hash")
    open var passwordHash: String = "",

    @Column(name = "created_at")
    open var createdAt: Instant = Instant.EPOCH,

    @Enumerated(EnumType.STRING)
    open var status: UserStatus = UserStatus.ACTIVE,
)

interface UserRows : JpaRepository<UserRow, UUID> {

    @Query(value = "SELECT credential_version FROM users WHERE id=?1 AND status='ACTIVE'", nativeQuery = true)
    fun activeVersion(id: UUID): Long?

    @Modifying
    @Query(
        value = """
            INSERT INTO users (
                id,
                name,
                email,
                password_hash,
                created_at,
                status
            )
            VALUES (?1, ?2, ?3, ?4, ?5, 'ACTIVE')
            ON CONFLICT (email) DO NOTHING
        """,
        nativeQuery = true,
    )
    fun register(
        id: UUID,
        name: String,
        email: String,
        hash: String,
        created: Instant,
    ): Int

    @Modifying
    @Query(
        value = """
            UPDATE users
            SET name = ?2
            WHERE id = ?1
              AND password_hash = ?3
              AND status = 'ACTIVE'
        """,
        nativeQuery = true,
    )
    fun rename(
        id: UUID,
        name: String,
        hash: String,
    ): Int

    fun findByEmailAndStatus(
        email: String,
        status: UserStatus
    ): UserRow?
}

@Component
class JpaUserRepository(
    private val rows: UserRows,
) : UserRepository, ActiveUserLookup {

    override fun version(id: UUID): Long? = rows.activeVersion(id)

    @Transactional
    override fun insert(user: User): Boolean {

        return rows.register(
            id = user.id,
            name = user.name,
            email = user.email.value,
            hash = user.passwordHash,
            created = user.createdAt,
        ) == 1
    }

    override fun get(id: UUID): User? {

        return rows.findById(id)
            .orElse(null)
            ?.let {

                User(
                    id = it.id,
                    name = it.name,
                    email = Email(it.email),
                    passwordHash = it.passwordHash,
                    createdAt = it.createdAt,
                    status = it.status,
                )
            }
    }

    @Transactional
    override fun updateName(user: User): Boolean {

        return rows.rename(
            id = user.id,
            name = user.name,
            hash = user.passwordHash,
        ) == 1
    }
}