package com.danidev.taskflow.user.domain

import java.time.Instant
import java.util.UUID

class User(
    val id: UUID,
    name: String,
    val email: Email,
    val passwordHash: String,
    val createdAt: Instant,
    val status: UserStatus = UserStatus.ACTIVE,
) {

    var name: String = validName(name)
        private set

    fun rename(value: String) {
        name = validName(value)
    }

    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is User) return false

        return id == other.id
    }

    override fun hashCode(): Int {
        return id.hashCode()
    }

    companion object {

        fun validName(raw: String): String {
            val name = raw.trim()

            if ('\u0000' in raw || name.length !in 1..80) {
                throw InvalidUser("Nombre inválido")
            }

            return name
        }

        fun validatePassword(raw: String) {
            if (
                raw.isBlank() ||
                raw.codePointCount(0, raw.length) !in 15..128
            ) {
                throw InvalidUser(
                    "Contraseña inválida, usa entre 15 y 128 caracteres"
                )
            }
        }
    }
}
