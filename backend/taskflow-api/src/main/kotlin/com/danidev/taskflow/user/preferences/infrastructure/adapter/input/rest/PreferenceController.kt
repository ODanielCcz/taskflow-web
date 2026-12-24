package com.danidev.taskflow.user.preferences.infrastructure.adapter.input.rest

import com.danidev.taskflow.user.preferences.application.InactiveAccount
import com.danidev.taskflow.user.preferences.application.Preferences
import com.danidev.taskflow.user.preferences.domain.InvalidPreference
import com.danidev.taskflow.user.preferences.domain.UserPreferences
import com.fasterxml.jackson.annotation.JsonProperty
import org.springframework.http.HttpStatus.BAD_REQUEST
import org.springframework.http.HttpStatus.UNAUTHORIZED
import org.springframework.http.ProblemDetail
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.web.bind.annotation.*

@RestController
@RequestMapping("/api/users/me/preferences")
class PreferenceController(private val preferences: Preferences) {
    class Replacement(
        @param:JsonProperty(required = true) val timeZone: String?,
        @param:JsonProperty(required = true) val firstDayOfWeek: Int,
        val initialView: String,
        val theme: String,
        @param:JsonProperty(required = true) val inAppNotifications: Boolean,
        @param:JsonProperty(required = true) val emailNotifications: Boolean,
    )
    class Theme(val theme: String)

    @GetMapping
    fun read() = preferences.read()

    @PutMapping
    fun replace(@RequestBody body: Replacement) = preferences.replace(
        UserPreferences(
            body.timeZone, body.firstDayOfWeek, body.initialView, body.theme,
            body.inAppNotifications, body.emailNotifications,
        ),
    )

    @PatchMapping("/theme")
    fun theme(@RequestBody body: Theme) = preferences.setTheme(body.theme)

    @ExceptionHandler(InvalidPreference::class)
    fun invalid(error: InvalidPreference): ProblemDetail =
        ProblemDetail.forStatusAndDetail(BAD_REQUEST, error.message.orEmpty())

    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun malformed(): ProblemDetail = ProblemDetail.forStatusAndDetail(BAD_REQUEST, "Revisa los campos de preferencias.")

    @ExceptionHandler(InactiveAccount::class)
    fun inactive(): ProblemDetail = ProblemDetail.forStatusAndDetail(UNAUTHORIZED, "Sesión finalizada.")
}
