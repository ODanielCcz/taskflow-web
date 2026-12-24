package com.danidev.taskflow.user.application.port.input

import com.danidev.taskflow.user.application.command.RegisterUserCommand
import com.danidev.taskflow.user.application.command.RenameUserCommand
import com.danidev.taskflow.user.application.result.UserProfile
import java.util.UUID

interface RegisterUserUseCase {

    fun register(command: RegisterUserCommand): UUID
}

interface FindUserUseCase {

    fun me(): UserProfile
    fun find(id: UUID): UserProfile
}

interface RenameUserUseCase {

    fun rename(command: RenameUserCommand)
}
