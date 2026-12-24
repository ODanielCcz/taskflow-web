package com.danidev.taskflow.auth.application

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

class InvalidCredentials : RuntimeException()

data class VerifiedAccount(val id: UUID, val version: Long)
