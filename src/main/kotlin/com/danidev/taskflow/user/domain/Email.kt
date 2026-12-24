package com.danidev.taskflow.user.domain

import com.danidev.taskflow.shared.domain.normalizedEmail

class Email(raw: String) {
    val value = normalizedEmail(raw) ?: throw InvalidUser("Correo inválido")

    override fun equals(other: Any?): Boolean {
        return other is Email && value == other.value
    }

    override fun hashCode(): Int = value.hashCode()
}
