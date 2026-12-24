package com.danidev.taskflow.task.domain.exception

class BlankTaskTitleException :
        TaskDomainException("Task title must not be blank")