package com.danidev.taskflow.auth.application.port.output

import com.danidev.taskflow.auth.application.LoginResult
import com.danidev.taskflow.auth.application.TokenPair
import com.danidev.taskflow.auth.application.VerifiedAccount
import java.util.UUID

fun interface CredentialVerifier {
    fun verify(email: String, password: String): VerifiedAccount
}

interface Sessions {
    fun open(account: VerifiedAccount): TokenPair
    fun rotate(raw: String): TokenPair?
    fun close(raw: String)
}

fun interface TokenGenerator {
    fun generate(userId: UUID): LoginResult
}
