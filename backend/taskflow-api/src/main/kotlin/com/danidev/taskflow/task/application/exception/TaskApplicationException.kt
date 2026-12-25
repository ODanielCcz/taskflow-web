package com.danidev.taskflow.task.application.exception

sealed class TaskApplicationException(
    message: String,
) : RuntimeException(message)
class TaskChangedException : TaskApplicationException(
    "La tarea ha cambiado. Conserva tus cambios y vuelve a abrirla antes de guardar."
)

class TaskAccessDenied : TaskApplicationException("Tu acceso al proyecto no permite esta operación.")
class ProjectClosed : TaskApplicationException("Restaura el proyecto antes de asignarle tareas.")
class RequestKeyConflict : TaskApplicationException("Esta clave ya se usó para crear otra tarea.")
class InvalidTaskCursor : TaskApplicationException("La posición de la lista ya no es válida. Vuelve a cargar las tareas.")
class InvalidTaskFilter : TaskApplicationException("Revisa el texto y las fechas de búsqueda.")
