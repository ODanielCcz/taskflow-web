package com.danidev.taskflow.user.preferences.application

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.user.preferences.application.port.output.PreferenceRepository
import com.danidev.taskflow.user.preferences.domain.UserPreferences

class InactiveAccount : RuntimeException()

class Preferences(
    private val actor: CurrentUser,
    private val repository: PreferenceRepository,
) {
    fun read() = repository.find(actor.id()) ?: throw InactiveAccount()

    fun replace(values: UserPreferences) = repository.save(actor.id(), values) ?: throw InactiveAccount()

    fun setTheme(theme: String): UserPreferences {
        UserPreferences.validateTheme(theme)
        return repository.updateTheme(actor.id(), theme) ?: throw InactiveAccount()
    }
}
