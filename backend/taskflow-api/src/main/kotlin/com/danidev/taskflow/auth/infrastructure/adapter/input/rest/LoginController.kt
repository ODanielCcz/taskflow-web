package com.danidev.taskflow.auth.infrastructure.adapter.input.rest

import com.danidev.taskflow.auth.application.InvalidCredentials
import com.danidev.taskflow.auth.application.LoginCommand
import com.danidev.taskflow.auth.application.port.input.LoginUseCase
import org.springframework.http.HttpStatus.*
import org.springframework.http.ProblemDetail
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.web.bind.annotation.*

class LoginRequest(
    val email: String,
    val password: String
)

@RestController
class LoginController(
    private val login: LoginUseCase
) {

    class RefreshRequest(
        val refreshToken: String
    )

    @PostMapping("/api/auth/login", headers = ["!X-TaskFlow-Web"])
    fun login(
        @RequestBody body: LoginRequest
    ) = login.execute(
        LoginCommand(
            body.email,
            body.password
        )
    )

    @PostMapping("/api/auth/refresh", headers = ["!X-TaskFlow-Web"])
    fun refresh(
        @RequestBody body: RefreshRequest
    ) = login.refresh(
        body.refreshToken
    )

    @PostMapping("/api/auth/logout", headers = ["!X-TaskFlow-Web"])
    @ResponseStatus(NO_CONTENT)
    fun logout(
        @RequestBody body: RefreshRequest
    ) = login.logout(
        body.refreshToken
    )

    @ExceptionHandler(InvalidCredentials::class)
    fun denied() =
        ProblemDetail.forStatusAndDetail(
            UNAUTHORIZED,
            "Credenciales inválidas"
        )

    @ExceptionHandler(
        HttpMessageNotReadableException::class
    )
    fun malformed() =
        ProblemDetail.forStatusAndDetail(
            BAD_REQUEST,
            "Solicitud de login inválida"
        )
}
