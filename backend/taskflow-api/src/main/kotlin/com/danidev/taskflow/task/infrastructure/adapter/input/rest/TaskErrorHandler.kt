package com.danidev.taskflow.task.infrastructure.adapter.input.rest

import com.danidev.taskflow.task.application.exception.InvalidTaskCursor
import com.danidev.taskflow.task.application.exception.InvalidTaskFilter
import com.danidev.taskflow.task.application.exception.TaskAccessDenied
import com.danidev.taskflow.task.application.exception.ProjectClosed
import com.danidev.taskflow.task.application.exception.RequestKeyConflict
import org.springframework.http.HttpStatus.FORBIDDEN
import com.danidev.taskflow.task.application.exception.TaskChangedException
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.query.InvalidPageException
import com.danidev.taskflow.task.domain.exception.TaskAlreadyCompletedException
import com.danidev.taskflow.task.domain.exception.TaskDomainException
import org.springframework.http.HttpStatus.BAD_REQUEST
import org.springframework.http.HttpStatus.CONFLICT
import org.springframework.http.HttpStatus.NOT_FOUND
import org.springframework.http.ProblemDetail
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.web.bind.MethodArgumentNotValidException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException

@RestControllerAdvice(basePackageClasses = [TaskController::class])
class TaskErrorHandler {
    @ExceptionHandler
    fun missing(e: TaskNotFoundException): ProblemDetail =
        ProblemDetail.forStatusAndDetail(NOT_FOUND, e.message.orEmpty())

    @ExceptionHandler
    fun denied(e: TaskAccessDenied): ProblemDetail =
        ProblemDetail.forStatusAndDetail(FORBIDDEN, e.message.orEmpty())

    @ExceptionHandler(TaskChangedException::class, TaskAlreadyCompletedException::class, ProjectClosed::class, RequestKeyConflict::class)
    fun conflict(e: RuntimeException): ProblemDetail =
        ProblemDetail.forStatusAndDetail(CONFLICT, e.message.orEmpty())

    @ExceptionHandler(TaskDomainException::class, InvalidTaskFilter::class, InvalidTaskCursor::class, InvalidPageException::class)
    fun invalid(e: RuntimeException): ProblemDetail =
        ProblemDetail.forStatusAndDetail(BAD_REQUEST, e.message.orEmpty())

    @ExceptionHandler(
        MethodArgumentNotValidException::class,
        HttpMessageNotReadableException::class,
        MethodArgumentTypeMismatchException::class,
    )
    fun badRequest(): ProblemDetail =
        ProblemDetail.forStatusAndDetail(BAD_REQUEST, "Revisa el cuerpo, el ID y el estado de la tarea.")
}
