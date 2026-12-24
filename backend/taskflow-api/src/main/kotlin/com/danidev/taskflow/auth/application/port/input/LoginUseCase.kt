package com.danidev.taskflow.auth.application.port.input

import com.danidev.taskflow.auth.application.LoginCommand
import com.danidev.taskflow.auth.application.TokenPair

interface LoginUseCase {
    fun execute(command: LoginCommand): TokenPair
    fun refresh(raw: String): TokenPair
    fun logout(raw: String)
}
