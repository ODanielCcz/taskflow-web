package com.danidev.taskflow.user.infrastructure.adapter.input.rest

import com.danidev.taskflow.user.application.exception.EditDenied
import com.danidev.taskflow.user.application.exception.EmailTaken
import com.danidev.taskflow.user.application.exception.InvalidAccountCode
import com.danidev.taskflow.user.application.exception.UserMissing
import com.danidev.taskflow.user.domain.InvalidUser
import org.springframework.core.annotation.Order
import org.springframework.http.HttpStatus.BAD_REQUEST
import org.springframework.http.HttpStatus.CONFLICT
import org.springframework.http.HttpStatus.FORBIDDEN
import org.springframework.http.HttpStatus.NOT_FOUND
import org.springframework.http.ProblemDetail
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException

@Order(0)
@RestControllerAdvice(
    assignableTypes = [UserController::class, AccountController::class],
)
class UserErrors {
    @ExceptionHandler
    fun invalidCode(error: InvalidAccountCode): ProblemDetail =
        ProblemDetail.forStatusAndDetail(BAD_REQUEST, error.message.orEmpty())

    @ExceptionHandler(
        HttpMessageNotReadableException::class,
        MethodArgumentTypeMismatchException::class,
    )
    fun malformed(): ProblemDetail {

        return ProblemDetail.forStatusAndDetail(
            BAD_REQUEST,
            "Solicitud de usuario inválida",
        )
    }

    @ExceptionHandler(InvalidUser::class)
    fun invalid(
        e: InvalidUser,
    ): ProblemDetail {

        return ProblemDetail.forStatusAndDetail(
            BAD_REQUEST,
            e.message.orEmpty(),
        )
    }

    @ExceptionHandler(EmailTaken::class)
    fun duplicate(): ProblemDetail {

        return ProblemDetail.forStatusAndDetail(
            CONFLICT,
            "Correo ya registrado",
        )
    }

    @ExceptionHandler(UserMissing::class)
    fun missing(): ProblemDetail {

        return ProblemDetail.forStatusAndDetail(
            NOT_FOUND,
            "Usuario no encontrado",
        )
    }

    @ExceptionHandler(EditDenied::class)
    fun denied(): ProblemDetail {

        return ProblemDetail.forStatusAndDetail(
            FORBIDDEN,
            "Cambio no autorizado",
        )
    }
}
