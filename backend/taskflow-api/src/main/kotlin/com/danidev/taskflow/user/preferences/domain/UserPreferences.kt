package com.danidev.taskflow.user.preferences.domain

import com.danidev.taskflow.shared.domain.isIanaZone

class InvalidPreference(message: String) : IllegalArgumentException(message)

data class UserPreferences(
    val timeZone: String? = null,
    val firstDayOfWeek: Int = 1,
    val initialView: String = "hoy",
    val theme: String = "dark",
    val inAppNotifications: Boolean = true,
    val emailNotifications: Boolean = false,
) {
    init {
        if (timeZone != null && !isIanaZone(timeZone)) throw InvalidPreference("Zona horaria desconocida.")
        if (firstDayOfWeek !in 0..1) throw InvalidPreference("La semana debe comenzar en domingo o lunes.")
        if (initialView !in views) throw InvalidPreference("Vista inicial desconocida.")
        validateTheme(theme)
    }

    companion object {
        private val views = setOf("hoy", "tareas", "proximas", "completadas", "tablero", "calendario", "estadisticas", "papelera")
        private val themes = setOf("dark", "light", "system")

        fun validateTheme(value: String) {
            if (value !in themes) throw InvalidPreference("Tema desconocido.")
        }
    }
}
