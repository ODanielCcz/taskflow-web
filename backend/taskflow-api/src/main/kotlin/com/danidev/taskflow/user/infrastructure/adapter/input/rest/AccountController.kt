package com.danidev.taskflow.user.infrastructure.adapter.input.rest

import com.danidev.taskflow.user.application.port.input.Accounts
import com.fasterxml.jackson.annotation.JsonProperty
import org.springframework.http.HttpStatus.*
import org.springframework.web.bind.annotation.*
import java.time.Instant
import java.util.UUID

@RestController
@RequestMapping("/api")
class AccountController(private val accounts: Accounts) {
    class Address(val email: String)
    class Password(val currentPassword: String)
    class Change(val currentPassword: String, val newPassword: String)
    class Reset(val code: String, val newPassword: String)
    class Verification(val code: String)
    data class AuditResponse(
        val actor: UUID?,
        val event: String,
        @get:JsonProperty("occurred_at") val occurredAt: Instant,
    )

    @GetMapping("/users/me/settings")
    fun settings() = accounts.settings()

    @GetMapping("/users/me/sessions")
    fun sessions() = accounts.sessions()

    @DeleteMapping("/users/me/sessions")
    @ResponseStatus(NO_CONTENT)
    fun all() = accounts.revoke(null)

    @DeleteMapping("/users/me/sessions/{session}")
    @ResponseStatus(NO_CONTENT)
    fun revoke(@PathVariable session: UUID) = accounts.revoke(session)

    @ConfirmsPassword
    @PutMapping("/users/me/password")
    @ResponseStatus(NO_CONTENT)
    fun change(@RequestBody body: Change) =
        accounts.change(body.currentPassword, body.newPassword)

    @ConfirmsPassword
    @DeleteMapping("/users/me")
    @ResponseStatus(NO_CONTENT)
    fun delete(@RequestBody body: Password) = accounts.delete(body.currentPassword)

    @PostMapping("/auth/recovery")
    @ResponseStatus(ACCEPTED)
    fun request(@RequestBody body: Address) = accounts.request(body.email)

    @PostMapping("/auth/reset")
    @ResponseStatus(NO_CONTENT)
    fun reset(@RequestBody body: Reset) = accounts.reset(body.code, body.newPassword)

    @PostMapping("/users/me/verification")
    @ResponseStatus(ACCEPTED)
    fun verification() = accounts.verification()

    @PostMapping("/auth/verify")
    @ResponseStatus(NO_CONTENT)
    fun verify(@RequestBody body: Verification) = accounts.verify(body.code)

    @GetMapping("/admin/audit")
    fun history() = accounts.audit().map { AuditResponse(it.actor, it.event, it.occurredAt) }
}
