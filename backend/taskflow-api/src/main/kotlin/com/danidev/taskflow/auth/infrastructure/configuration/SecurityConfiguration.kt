package com.danidev.taskflow.auth.infrastructure.configuration

import com.danidev.taskflow.auth.application.port.output.CredentialVerifier
import com.danidev.taskflow.auth.application.port.output.Sessions
import com.danidev.taskflow.auth.application.service.LoginService
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.http.HttpMethod
import org.springframework.security.authentication.*
import org.springframework.security.authentication.dao.DaoAuthenticationProvider
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.config.http.SessionCreationPolicy
import org.springframework.security.core.userdetails.UserDetailsService
import org.springframework.security.crypto.password.PasswordEncoder
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.security.web.SecurityFilterChain

@Configuration(proxyBeanMethods = false)
class SecurityConfiguration {

    @Bean
    fun apiSecurity(
        http: HttpSecurity,
        decoder: JwtDecoder
    ): SecurityFilterChain {

        return http
            .sessionManagement {
                it.sessionCreationPolicy(
                    SessionCreationPolicy.STATELESS
                )
            }
            .csrf {
                it.ignoringRequestMatchers("/api/**")
            }
            .oauth2ResourceServer {
                it.jwt { jwt ->
                    jwt.decoder(decoder)
                }
            }
            .authorizeHttpRequests {
                // Only upgrade the transport. LiveSocket authenticates the first frame before subscribing.
                it.requestMatchers(HttpMethod.GET, "/api/live").permitAll()

                it.requestMatchers(
                    HttpMethod.POST,
                    "/api/auth/register",
                    "/api/auth/login",
                    "/api/auth/refresh",
                    "/api/auth/logout",
                    "/api/auth/recovery",
                    "/api/auth/reset",
                    "/api/auth/verify"
                ).permitAll()

                it.requestMatchers(
                    "/swagger-ui/**",
                    "/swagger-ui.html",
                    "/v3/api-docs/**",
                    "/error",
                    "/readyz",
                    "/actuator/health",
                    "/actuator/health/**"
                ).permitAll()

                it.requestMatchers(
                    "/api/projects", "/api/projects/**",
                    "/api/invitations", "/api/invitations/**",
                    "/api/tags", "/api/tags/**", "/api/activity",
                    "/api/tasks",
                    "/api/tasks/**",
                    "/api/users/**",
                    "/api/admin/**"
                ).authenticated()

                it.requestMatchers("/actuator/prometheus").access { _, context ->
                    org.springframework.security.authorization.AuthorizationDecision(
                        context.request.localPort == 9091
                    )
                }

                it.anyRequest().denyAll()
            }
            .build()
    }

    @Bean
    fun authenticationManager(
        details: UserDetailsService,
        encoder: PasswordEncoder
    ): AuthenticationManager {

        val provider = DaoAuthenticationProvider(details)

        provider.setPasswordEncoder(encoder)

        return ProviderManager(provider)
    }

    @Bean
    fun loginService(
        verifier: CredentialVerifier,
        sessions: Sessions
    ) = LoginService(
        verifier,
        sessions
    )
}
