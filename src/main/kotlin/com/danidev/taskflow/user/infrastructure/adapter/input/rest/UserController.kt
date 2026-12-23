package com.danidev.taskflow.user.infrastructure.adapter.input.rest

import com.danidev.taskflow.user.application.command.RegisterUserCommand
import com.danidev.taskflow.user.application.command.RenameUserCommand
import com.danidev.taskflow.user.application.port.input.FindUserUseCase
import com.danidev.taskflow.user.application.port.input.RegisterUserUseCase
import com.danidev.taskflow.user.application.port.input.RenameUserUseCase
import com.danidev.taskflow.user.application.result.UserProfile
import org.springframework.http.HttpStatus.CREATED
import org.springframework.http.HttpStatus.NO_CONTENT
import org.springframework.http.ResponseEntity
import org.springframework.security.access.AccessDeniedException
import org.springframework.web.bind.annotation.*
import java.net.URI
import java.security.Principal
import java.util.UUID

class RegisterRequest(
    val name: String,
    val email: String,
    val password: String,
)

class RenameUserRequest(
    val name: String,
    val currentPassword: String,
)

data class RegisteredUser(
    val id: UUID,
)

@RestController
class UserController(
    private val registration: RegisterUserUseCase,
    private val profiles: FindUserUseCase,
    private val names: RenameUserUseCase,
) {

    @PostMapping("/api/auth/register")
    @ResponseStatus(CREATED)
    fun register(
        @RequestBody body: RegisterRequest,
    ): ResponseEntity<RegisteredUser> {

        val command = RegisterUserCommand(
            name = body.name,
            email = body.email,
            password = body.password,
        )

        val id = registration.register(command)

        return ResponseEntity
            .created(URI.create("/api/users/$id"))
            .body(RegisteredUser(id))
    }

    @GetMapping("/api/users/me")
    fun me(
        principal: Principal
    ): UserProfile {

        return profiles.find(
            UUID.fromString(principal.name)
        )
    }

    private fun checkOwner(
        id: UUID,
        principal: Principal
    ) {

        if (id.toString() != principal.name) {
            throw AccessDeniedException(
                "Acceso denegado"
            )
        }
    }

    @GetMapping("/api/users/{id}")
    fun profile(
        principal: Principal,
        @PathVariable("id") id: UUID,
    ): UserProfile {

        checkOwner(id, principal)

        return profiles.find(id)
    }

    @ConfirmsPassword
    @PatchMapping("/api/users/{id}/name")
    @ResponseStatus(NO_CONTENT)
    fun rename(
        principal: Principal,
        @PathVariable("id") id: UUID,
        @RequestBody body: RenameUserRequest,
    ) {

        checkOwner(id, principal)

        val command = RenameUserCommand(
            id = id,
            name = body.name,
            currentPassword = body.currentPassword,
        )

        names.rename(command)
    }
}
