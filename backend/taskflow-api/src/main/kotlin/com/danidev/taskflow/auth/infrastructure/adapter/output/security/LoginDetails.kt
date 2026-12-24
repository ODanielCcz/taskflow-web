package com.danidev.taskflow.auth.infrastructure.adapter.output.security

import com.danidev.taskflow.auth.application.InvalidCredentials
import com.danidev.taskflow.auth.application.VerifiedAccount
import com.danidev.taskflow.auth.application.port.output.CredentialVerifier
import com.danidev.taskflow.user.api.LoginLookup
import org.springframework.security.authentication.AuthenticationManager
import org.springframework.security.authentication.BadCredentialsException
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken
import org.springframework.security.core.userdetails.User
import org.springframework.security.core.userdetails.UserDetails
import org.springframework.security.core.userdetails.UserDetailsService
import org.springframework.security.core.userdetails.UsernameNotFoundException
import org.springframework.stereotype.Component
import org.springframework.web.context.request.RequestAttributes
import org.springframework.web.context.request.RequestContextHolder

// The version must describe the same row snapshot as the hash checked by Spring Security.
private class LoginPrincipal(val account: VerifiedAccount, hash: String) :
    User(account.id.toString(), hash, emptyList())

@Component
class LoginDetails(private val users: LoginLookup) : UserDetailsService {
    override fun loadUserByUsername(username: String): UserDetails {
        val login = users.credentials(username) ?: throw UsernameNotFoundException("Credenciales inválidas")
        RequestContextHolder.getRequestAttributes()
            ?.setAttribute("loginActor", login.id, RequestAttributes.SCOPE_REQUEST)
        return LoginPrincipal(VerifiedAccount(login.id, login.version), login.passwordHash)
    }
}

@Component
class SpringCredentialVerifier(private val manager: AuthenticationManager) : CredentialVerifier {
    override fun verify(email: String, password: String): VerifiedAccount {
        val token = UsernamePasswordAuthenticationToken.unauthenticated(email, password)
        try {
            val principal = manager.authenticate(token).principal as? LoginPrincipal
            return principal?.account ?: throw InvalidCredentials()
        } catch (_: BadCredentialsException) {
            throw InvalidCredentials()
        } finally {
            token.eraseCredentials()
        }
    }
}
