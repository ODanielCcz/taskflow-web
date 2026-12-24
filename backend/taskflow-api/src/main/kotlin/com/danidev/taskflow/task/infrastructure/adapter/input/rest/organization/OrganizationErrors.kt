package com.danidev.taskflow.task.infrastructure.adapter.input.rest.organization

import com.danidev.taskflow.task.application.organization.OrganizationConflict
import com.danidev.taskflow.task.application.organization.OrganizationMissing
import com.danidev.taskflow.task.domain.InvalidOrganizationValue
import org.springframework.http.HttpStatus.*
import org.springframework.http.ProblemDetail
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice

@RestControllerAdvice(basePackageClasses = [OrganizationErrors::class])
class OrganizationErrors {
    @ExceptionHandler
    fun invalid(e: InvalidOrganizationValue) = ProblemDetail.forStatusAndDetail(BAD_REQUEST, e.message.orEmpty())

    @ExceptionHandler
    fun missing(e: OrganizationMissing) = ProblemDetail.forStatusAndDetail(NOT_FOUND, e.message.orEmpty())

    @ExceptionHandler
    fun conflict(e: OrganizationConflict) = ProblemDetail.forStatusAndDetail(CONFLICT, e.message.orEmpty())
}
