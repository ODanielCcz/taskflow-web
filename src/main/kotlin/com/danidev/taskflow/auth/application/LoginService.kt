package com.danidev.taskflow.auth.application

import com.danidev.taskflow.user.domain.Email
import com.danidev.taskflow.user.domain.InvalidUser
import java.util.UUID

class LoginCommand(
    val email: String,
    val password: String
)

class LoginResult(
    val accessToken: String,
    val tokenType: String,
    val expiresIn: Long
)

class TokenPair(
    val accessToken: String,
    val tokenType: String,
    val expiresIn: Long,
    val refreshToken: String
)

fun interface TokenGenerator {

    fun generate(userId: UUID): LoginResult
}

class InvalidCredentials : RuntimeException()

interface LoginUseCase {

    fun execute(command: LoginCommand): TokenPair

    fun refresh(raw: String): TokenPair

    fun logout(raw: String)
}

data class VerifiedAccount(val id: UUID, val version: Long)

fun interface CredentialVerifier {

    fun verify(
        email: String,
        password: String
    ): VerifiedAccount
}

interface Sessions {

    fun open(account: VerifiedAccount): TokenPair

    fun rotate(raw: String): TokenPair?

    fun close(raw: String)
}

class LoginService(
    private val verifier: CredentialVerifier,
    private val sessions: Sessions
) : LoginUseCase {

    override fun execute(
        command: LoginCommand
    ): TokenPair {

        if (
            command.password.isBlank() ||
            command.password.length > 256
        ) {
            throw InvalidCredentials()
        }

        val email = try {
            Email(command.email).value
        } catch (_: InvalidUser) {
            throw InvalidCredentials()
        }

        return sessions.open(
            verifier.verify(
                email,
                command.password
            )
        )
    }

    override fun refresh(
        raw: String
    ): TokenPair {

        return sessions.rotate(raw)
            ?: throw InvalidCredentials()
    }

    override fun logout(
        raw: String
    ) {
        sessions.close(raw)
    }
}
