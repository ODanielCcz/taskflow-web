package com.danidev.taskflow.auth.application.service

import com.danidev.taskflow.auth.application.InvalidCredentials
import com.danidev.taskflow.auth.application.LoginCommand
import com.danidev.taskflow.auth.application.TokenPair
import com.danidev.taskflow.auth.application.port.input.LoginUseCase
import com.danidev.taskflow.auth.application.port.output.CredentialVerifier
import com.danidev.taskflow.auth.application.port.output.Sessions
import com.danidev.taskflow.shared.domain.normalizedEmail

class LoginService(
    private val verifier: CredentialVerifier,
    private val sessions: Sessions,
) : LoginUseCase {
    override fun execute(command: LoginCommand): TokenPair {
        if (command.password.isBlank() || command.password.length > 256) throw InvalidCredentials()
        val email = normalizedEmail(command.email) ?: throw InvalidCredentials()
        return sessions.open(verifier.verify(email, command.password))
    }

    override fun refresh(raw: String) = sessions.rotate(raw) ?: throw InvalidCredentials()

    override fun logout(raw: String) = sessions.close(raw)
}
