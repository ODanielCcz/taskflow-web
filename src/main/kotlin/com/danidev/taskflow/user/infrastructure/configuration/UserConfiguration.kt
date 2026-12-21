package com.danidev.taskflow.user.infrastructure.configuration

import com.danidev.taskflow.user.application.port.output.PasswordHasher
import com.danidev.taskflow.user.application.port.output.UserRepository
import com.danidev.taskflow.user.application.service.UserService
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import java.time.Clock

@Configuration(proxyBeanMethods = false)
class UserConfiguration {

    @Bean
    fun userService(
        users: UserRepository,
        passwords: PasswordHasher,
        clock: Clock,
    ): UserService {

        return UserService(
            users = users,
            passwords = passwords,
            clock = clock,
        )
    }
}