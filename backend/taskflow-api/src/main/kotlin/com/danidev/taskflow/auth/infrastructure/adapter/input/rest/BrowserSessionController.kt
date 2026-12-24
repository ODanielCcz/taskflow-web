package com.danidev.taskflow.auth.infrastructure.adapter.input.rest

import com.danidev.taskflow.auth.application.InvalidCredentials
import com.danidev.taskflow.auth.application.LoginCommand
import com.danidev.taskflow.auth.application.LoginResult
import com.danidev.taskflow.auth.application.TokenPair
import com.danidev.taskflow.auth.application.port.input.LoginUseCase
import jakarta.servlet.http.HttpServletResponse
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseCookie
import org.springframework.web.bind.annotation.*
import java.time.Duration

private const val COOKIE = "__Host-taskflow"
private const val WEB = "X-TaskFlow-Web=1"

// Only same-origin web requests with the explicit header can use cookies.
// The JSON endpoints never authenticate by cookie.
@RestController
@RequestMapping("/api/auth", headers = [WEB])
class BrowserSessionController(private val sessions: LoginUseCase) {
    @PostMapping("/login")
    fun login(@RequestBody body: LoginRequest, response: HttpServletResponse): LoginResult =
        send(sessions.execute(LoginCommand(body.email, body.password)), response)

    @PostMapping("/refresh")
    fun refresh(
        @CookieValue(name = COOKIE, required = false) raw: String?,
        response: HttpServletResponse,
    ): LoginResult = send(sessions.refresh(raw ?: throw InvalidCredentials()), response)

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun logout(
        @CookieValue(name = COOKIE, required = false) raw: String?,
        response: HttpServletResponse,
    ) {
        raw?.let(sessions::logout)
        cookie(response, "")
    }

    @ExceptionHandler(InvalidCredentials::class)
    @ResponseStatus(HttpStatus.UNAUTHORIZED)
    fun denied(response: HttpServletResponse) {
        cookie(response, "")
    }

    private fun send(pair: TokenPair, response: HttpServletResponse): LoginResult {
        cookie(response, pair.refreshToken)
        return LoginResult(pair.accessToken, pair.tokenType, pair.expiresIn)
    }

    private fun cookie(response: HttpServletResponse, value: String) {
        val cookie = ResponseCookie.from(COOKIE, value)
            .httpOnly(true).secure(true).sameSite("Strict").path("/")
            .maxAge(if (value.isEmpty()) Duration.ZERO else Duration.ofDays(7))
            .build()
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store")
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString())
    }
}
