package com.danidev.taskflow.task.application.command

data class CreateTaskCommand(
    val title: String,
    val description: String? = null,
)