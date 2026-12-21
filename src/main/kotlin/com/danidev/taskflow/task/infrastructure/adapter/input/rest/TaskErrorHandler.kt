package com.danidev.taskflow.task.infrastructure.adapter.input.rest

import com.danidev.taskflow.task.application.exception.TaskNotFoundException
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
import com.danidev.taskflow.task.application.query.InvalidPageException

@RestControllerAdvice
class TaskErrorHandler {

    // Tarea inexistente

    @ExceptionHandler
    fun missing(
        e: TaskNotFoundException,
    ): ProblemDetail {

        return ProblemDetail.forStatusAndDetail(
            NOT_FOUND,
            e.message.orEmpty(),
        )
    }

    // Tarea que ya fue completada

    @ExceptionHandler
    fun conflict(
        e: TaskAlreadyCompletedException,
    ): ProblemDetail {

        return ProblemDetail.forStatusAndDetail(
            CONFLICT,
            e.message.orEmpty(),
        )
    }

    // Reglas de negocio incumplidas

    @ExceptionHandler
    fun invalid(
        e: TaskDomainException,
    ): ProblemDetail {

        return ProblemDetail.forStatusAndDetail(
            BAD_REQUEST,
            e.message.orEmpty(),
        )
    }

    // Datos de entrada inválidos

    @ExceptionHandler(
        MethodArgumentNotValidException::class,
        HttpMessageNotReadableException::class,
        MethodArgumentTypeMismatchException::class,
    )
    fun badRequest(): ProblemDetail {

        return ProblemDetail.forStatusAndDetail(
            BAD_REQUEST,
            "Revisa el cuerpo, el ID y el estado de la tarea.",
        )
    }

    @ExceptionHandler
    fun page(
        e: InvalidPageException,
    ): ProblemDetail {

        return ProblemDetail.forStatusAndDetail(
            BAD_REQUEST,
            e.message.orEmpty(),
        )
    }
}