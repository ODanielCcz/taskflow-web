package com.danidev.taskflow.user.preferences.infrastructure.configuration

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.user.preferences.application.Preferences
import com.danidev.taskflow.user.preferences.application.port.output.PreferenceRepository
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration

@Configuration(proxyBeanMethods = false)
class PreferenceConfiguration {
    @Bean
    fun preferences(actor: CurrentUser, repository: PreferenceRepository) = Preferences(actor, repository)
}
