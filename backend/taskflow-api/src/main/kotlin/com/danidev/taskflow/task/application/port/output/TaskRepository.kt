package com.danidev.taskflow.task.application.port.output

/** Composite contract for persistence adapters. Use cases request individual capabilities. */
interface TaskRepository : TaskReader, TaskWriter, TaskTransitions
