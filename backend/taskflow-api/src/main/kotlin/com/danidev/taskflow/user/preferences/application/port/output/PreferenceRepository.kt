package com.danidev.taskflow.user.preferences.application.port.output

import com.danidev.taskflow.user.preferences.domain.UserPreferences
import java.util.UUID

interface PreferenceRepository {
    fun find(user: UUID): UserPreferences?
    fun save(user: UUID, values: UserPreferences): UserPreferences?
    fun updateTheme(user: UUID, theme: String): UserPreferences?
}
