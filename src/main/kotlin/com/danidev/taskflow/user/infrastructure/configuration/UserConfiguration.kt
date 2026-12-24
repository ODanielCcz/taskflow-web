package com.danidev.taskflow.user.infrastructure.configuration

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.user.application.port.output.AccountMail
import com.danidev.taskflow.user.application.port.output.AccountRepository
import com.danidev.taskflow.user.application.port.output.PasswordHasher
import com.danidev.taskflow.user.application.port.output.UserRepository
import com.danidev.taskflow.user.application.service.AccountService
import com.danidev.taskflow.user.application.service.UserService
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.transaction.support.TransactionTemplate
import java.time.Clock

@Configuration(proxyBeanMethods = false)
class UserConfiguration {
    @Bean
    fun userService(users: UserRepository, passwords: PasswordHasher, clock: Clock, actor: CurrentUser) =
        UserService(users, passwords, clock, actor)

    @Bean
    fun accountService(
        actor: CurrentUser,
        accounts: AccountRepository,
        passwords: PasswordHasher,
        mail: AccountMail,
        transactions: TransactionTemplate,
    ) = AccountService(actor, accounts, passwords, mail) { action ->
        transactions.executeWithoutResult { action() }
    }
}
