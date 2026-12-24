package com.danidev.taskflow.shared.infrastructure.configuration

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.security.authentication.AuthenticationCredentialsNotFoundException
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken
import java.util.UUID

@Configuration(proxyBeanMethods = false)
class CurrentUserConfiguration {
    @Bean
    fun currentUser() = CurrentUser {
        val auth = SecurityContextHolder.getContext().authentication
        if (auth !is JwtAuthenticationToken || !auth.isAuthenticated) {
            throw AuthenticationCredentialsNotFoundException("Se requiere un usuario autenticado")
        }
        UUID.fromString(auth.name)
    }
}
