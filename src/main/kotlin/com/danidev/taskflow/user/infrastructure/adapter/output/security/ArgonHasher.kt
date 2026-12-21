package com.danidev.taskflow.user.infrastructure.adapter.output.security

import com.danidev.taskflow.user.application.port.output.PasswordHasher
import com.danidev.taskflow.user.domain.UserStatus
import com.danidev.taskflow.user.infrastructure.adapter.output.persistence.UserRows
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.security.core.userdetails.*
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder
import org.springframework.security.crypto.password.PasswordEncoder
import org.springframework.stereotype.Component

@Configuration(proxyBeanMethods = false)
class PasswordConfiguration {

    @Bean
    fun passwordEncoder(): PasswordEncoder =
        Argon2PasswordEncoder(16, 32, 1, 19456, 2)
}

@Component
class ArgonHasher(
    private val encoder: PasswordEncoder
) : PasswordHasher {

    override fun hash(raw: String) =
        requireNotNull(encoder.encode(raw))

    override fun matches(
        raw: String,
        hash: String
    ) = encoder.matches(raw, hash)
}

@Component
class LoginDetails(
    private val rows: UserRows
) : UserDetailsService {

    override fun loadUserByUsername(
        username: String
    ): UserDetails {

        val row = rows.findByEmailAndStatus(
            username,
            UserStatus.ACTIVE
        ) ?: throw UsernameNotFoundException(
            "Credenciales inválidas"
        )

        return User(
            row.id.toString(),
            row.passwordHash,
            emptyList()
        )
    }
}