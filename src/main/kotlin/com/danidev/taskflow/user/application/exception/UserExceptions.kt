package com.danidev.taskflow.user.application.exception

class EmailTaken : RuntimeException()

class UserMissing : RuntimeException()

class EditDenied : RuntimeException()
class InvalidAccountCode : RuntimeException("Código inválido o caducado")
