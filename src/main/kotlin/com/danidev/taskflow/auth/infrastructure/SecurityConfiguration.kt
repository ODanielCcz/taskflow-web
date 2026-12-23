package com.danidev.taskflow.auth.infrastructure

import com.danidev.taskflow.auth.application.*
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
import java.util.UUID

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
    fun verifier(
        manager: AuthenticationManager,
        db: org.springframework.jdbc.core.JdbcTemplate,
    ) = CredentialVerifier { email, password ->

        val token =
            UsernamePasswordAuthenticationToken
                .unauthenticated(
                    email,
                    password
                )

        try {
            val account = db.queryForList(
                "SELECT id, credential_version FROM users WHERE email=? AND status='ACTIVE'", email
            ).singleOrNull()
            val id = account?.get("id") as? UUID
            val request = org.springframework.web.context.request.RequestContextHolder.getRequestAttributes()
            if (id != null) request?.setAttribute("loginActor", id, 0)
            if (UUID.fromString(manager.authenticate(token).name) != id) {
                throw InvalidCredentials()
            }
            VerifiedAccount(id, account["credential_version"] as Long)
        } catch (_: BadCredentialsException) {
            throw InvalidCredentials()
        } finally {
            token.eraseCredentials()
        }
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
