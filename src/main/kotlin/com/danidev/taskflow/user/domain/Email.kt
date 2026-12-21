package com.danidev.taskflow.user.domain

class Email(raw: String) {

    val value = raw.trim().lowercase()

    init {
        if (
            value.length > 254 ||
            !pattern.matches(value)
        ) {
            throw InvalidUser("Correo inválido")
        }
    }

    override fun equals(other: Any?): Boolean {
        return other is Email && value == other.value
    }

    override fun hashCode(): Int {
        return value.hashCode()
    }

    companion object {

        private const val LABEL =
            "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"

        private val pattern = Regex(
            """(?=.{1,64}@)[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@$LABEL(?:\.$LABEL)+"""
        )
    }
}