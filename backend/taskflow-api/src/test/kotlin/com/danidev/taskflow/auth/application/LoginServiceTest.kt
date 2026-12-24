package com.danidev.taskflow.auth.application

import com.danidev.taskflow.auth.application.port.output.CredentialVerifier
import com.danidev.taskflow.auth.application.port.output.Sessions
import com.danidev.taskflow.auth.application.service.LoginService
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.util.UUID

class LoginServiceTest {
    private val account = VerifiedAccount(UUID.randomUUID(), 42L)
    private val pair = TokenPair("new-access", "Bearer", 900, "new-refresh")
    private val sessions = object : Sessions {
        override fun open(account: VerifiedAccount): TokenPair {
            assertSame(this@LoginServiceTest.account, account)
            return pair
        }
        override fun rotate(raw: String) = pair.takeIf { raw == "active" }
        override fun close(raw: String) = assertEquals("close", raw)
    }

    @Test
    fun `only email is normalized and the verified version goes into the session`() {
        val login = LoginService(CredentialVerifier { email, password ->
            assertEquals("me@example.org", email)
            assertEquals(" Pass ", password)
            account
        }, sessions)
        assertSame(pair, login.execute(LoginCommand(" ME@EXAMPLE.ORG ", " Pass ")))
    }

    @Test
    fun `invalid input is rejected before looking up credentials`() {
        val login = LoginService({ _, _ -> error("unexpected lookup") }, sessions)
        for (command in listOf(
            LoginCommand("invalid", "pass"),
            LoginCommand("me@example.org", "  "),
            LoginCommand("me@example.org", "x".repeat(257)),
        )) {
            assertThrows<InvalidCredentials> { login.execute(command) }
        }
    }

    @Test
    fun `refresh and logout delegate only to the session port`() {
        val login = LoginService({ _, _ -> error("unexpected lookup") }, sessions)
        assertSame(pair, login.refresh("active"))
        assertThrows<InvalidCredentials> { login.refresh("expired") }
        login.logout("close")
    }
}
