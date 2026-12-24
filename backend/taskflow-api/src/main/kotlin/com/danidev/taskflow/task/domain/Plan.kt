package com.danidev.taskflow.task.domain

import com.danidev.taskflow.task.domain.exception.InvalidPlan
import java.time.LocalDate
import java.util.UUID

enum class Recurrence { DAILY, WEEKLY, MONTHLY }

enum class Priority { LOW, NORMAL, HIGH }

data class Plan(
    val priority: Priority = Priority.NORMAL,
    val dueDate: LocalDate? = null,
    val category: String? = null,
    val tags: Set<String> = emptySet(),
    val projectId: UUID? = null,
    val recurrence: Recurrence? = null,
) {
    fun normalized(): Plan {
        if (recurrence != null && dueDate == null) {
            throw InvalidPlan("Para repetir la tarea elige una fecha de vencimiento.")
        }
        if (dueDate != null && dueDate.year !in 1..9999) throw InvalidPlan("Fecha fuera del intervalo admitido.")
        val category = category?.trim()
        if (category != null && (category.length !in 1..60 || '\u0000' in category)) {
            throw InvalidPlan("La categoría debe tener entre 1 y 60 caracteres válidos.")
        }
        if (tags.size > 20) throw InvalidPlan("Usa hasta 20 etiquetas.")
        val labels = tags.mapTo(linkedSetOf()) { value ->
            val label = value.trim()
            if (label.length !in 1..40 || ',' in label || '\u0000' in label) {
                throw InvalidPlan("Cada etiqueta debe tener entre 1 y 40 caracteres válidos, sin comas.")
            }
            label
        }
        return copy(category = category, tags = labels)
    }
}
