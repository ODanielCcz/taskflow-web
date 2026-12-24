package com.danidev.taskflow.user.application.service

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.user.application.command.RegisterUserCommand
import com.danidev.taskflow.user.application.command.RenameUserCommand
import com.danidev.taskflow.user.application.exception.EditDenied
import com.danidev.taskflow.user.application.exception.EmailTaken
import com.danidev.taskflow.user.application.exception.UserMissing
import com.danidev.taskflow.user.application.port.input.FindUserUseCase
import com.danidev.taskflow.user.application.port.input.RegisterUserUseCase
import com.danidev.taskflow.user.application.port.input.RenameUserUseCase
import com.danidev.taskflow.user.application.port.output.PasswordHasher
import com.danidev.taskflow.user.application.port.output.UserRepository
import com.danidev.taskflow.user.application.result.UserProfile
import com.danidev.taskflow.user.domain.Email
import com.danidev.taskflow.user.domain.User
import com.danidev.taskflow.user.domain.UserStatus
import java.time.Clock
import java.util.UUID

class UserService(
    private val users: UserRepository,
    private val passwords: PasswordHasher,
    private val clock: Clock,
    private val actor: CurrentUser,
) : RegisterUserUseCase,
    FindUserUseCase,
    RenameUserUseCase {

    override fun register(
        command: RegisterUserCommand,
    ): UUID {

        val name = User.validName(command.name)

        val email = Email(command.email)

        User.validatePassword(command.password)

        val user = User(
            id = UUID.randomUUID(),
            name = name,
            email = email,
            passwordHash = passwords.hash(command.password),
            createdAt = clock.instant(),
        )

        if (!users.insert(user)) {
            throw EmailTaken()
        }

        return user.id
    }

    override fun me(): UserProfile = profile(actor.id())

    override fun find(id: UUID): UserProfile {
        checkOwner(id)
        return profile(id)
    }

    private fun profile(id: UUID): UserProfile {
        val user = active(id)
        return UserProfile(user.id, user.name)
    }

    private fun checkOwner(id: UUID) {
        if (actor.id() != id) throw EditDenied()
    }

    override fun rename(command: RenameUserCommand) {
        checkOwner(command.id)
        val user = active(command.id)
        passwords.confirm(command.currentPassword, user.passwordHash)
        user.rename(command.name)

        if (!users.updateName(user)) {
            throw EditDenied()
        }
    }

    private fun active(id: UUID): User {
        return users.get(id)
            ?.takeIf { it.status == UserStatus.ACTIVE }
            ?: throw UserMissing()
    }
}
