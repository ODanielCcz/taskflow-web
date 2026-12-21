package com.danidev.taskflow.user.infrastructure.adapter.input.rest

import com.danidev.taskflow.user.application.*
import com.danidev.taskflow.user.domain.InvalidUser
import org.springframework.web.bind.annotation.*
import org.springframework.http.HttpStatus.*
import java.security.Principal
import java.util.UUID

@RestController
@RequestMapping("/api")
class AccountController(private val accounts: Accounts) {
    class Address(val email: String)
    class Password(val currentPassword: String)
    class Change(val currentPassword: String, val newPassword: String)
    class Reset(val code: String, val newPassword: String)
    class Verification(val code: String)
    private fun Principal.id() = UUID.fromString(name)

    @GetMapping("/users/me/settings")
    fun settings(user: Principal) = accounts.settings(user.id())

    @GetMapping("/users/me/sessions")
    fun sessions(user: Principal) = accounts.sessions(user.id())

    @DeleteMapping("/users/me/sessions")
    @ResponseStatus(NO_CONTENT)
    fun all(user: Principal) = accounts.revoke(user.id(), null)

    @DeleteMapping("/users/me/sessions/{session}")
    @ResponseStatus(NO_CONTENT)
    fun revoke(user: Principal, @PathVariable session: UUID) = accounts.revoke(user.id(), session)

    @PutMapping("/users/me/password")
    @ResponseStatus(NO_CONTENT)
    fun change(user: Principal, @RequestBody body: Change) =
        accounts.change(user.id(), body.currentPassword, body.newPassword)

    @DeleteMapping("/users/me")
    @ResponseStatus(NO_CONTENT)
    fun delete(user: Principal, @RequestBody body: Password) = accounts.delete(user.id(), body.currentPassword)

    @PostMapping("/auth/recovery")
    @ResponseStatus(ACCEPTED)
    fun request(@RequestBody body: Address) = accounts.request(body.email)

    @PostMapping("/auth/reset")
    @ResponseStatus(NO_CONTENT)
    fun reset(@RequestBody body: Reset) = accounts.consume(body.code, Purpose.RESET, body.newPassword)

    @PostMapping("/users/me/verification")
    @ResponseStatus(ACCEPTED)
    fun verification(user: Principal) = accounts.verification(user.id())

    @PostMapping("/auth/verify")
    @ResponseStatus(NO_CONTENT)
    fun verify(@RequestBody body: Verification) = accounts.consume(body.code, Purpose.VERIFY, null)

    @GetMapping("/admin/audit")
    fun history(user: Principal) = accounts.audit(user.id())

    @ExceptionHandler(InvalidUser::class)
    @ResponseStatus(BAD_REQUEST)
    fun invalid() = Unit
}
