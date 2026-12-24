package com.danidev.taskflow.user.application.port.output

import com.danidev.taskflow.user.domain.User
import java.util.UUID

interface UserRepository {

    fun insert(user: User): Boolean

    fun get(id: UUID): User?

    fun updateName(user: User): Boolean
}