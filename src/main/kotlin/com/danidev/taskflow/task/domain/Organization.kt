package com.danidev.taskflow.task.domain

private val colorFormat = Regex("#[0-9A-Fa-f]{6}")
private val iconFormat = Regex("[A-Za-z0-9_-]{1,24}")

class InvalidOrganizationValue(message: String) : RuntimeException(message)

private fun validColor(value: String): String =
    value.takeIf { colorFormat.matches(it) }?.uppercase()
        ?: throw InvalidOrganizationValue("Usa un color hexadecimal de seis dígitos, por ejemplo #64748B.")

data class ProjectFields(
    val name: String,
    val color: String = "#64748B",
    val icon: String = "folder",
) {
    fun normalized(): ProjectFields {
        val title = name.trim()
        if (title.length !in 1..80 || title.any(Char::isISOControl)) {
            throw InvalidOrganizationValue("El proyecto necesita un nombre de 1 a 80 caracteres.")
        }
        if (!iconFormat.matches(icon)) throw InvalidOrganizationValue("El icono del proyecto no es válido.")
        return copy(name = title, color = validColor(color))
    }
}

data class TagFields(val name: String, val color: String = "#64748B") {
    fun normalized(): TagFields {
        val label = Plan(tags = setOf(name)).normalized().tags.single()
        return TagFields(label, validColor(color))
    }
}

enum class ProjectRole {
    OWNER, EDITOR, VIEWER;

    fun assignable(): ProjectRole {
        if (this == OWNER) throw InvalidOrganizationValue("Elige un permiso de lectura o de edición.")
        return this
    }
}
