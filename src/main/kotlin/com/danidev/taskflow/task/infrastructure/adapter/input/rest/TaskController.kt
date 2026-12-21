package com.danidev.taskflow.task.infrastructure.adapter.input.rest

import com.danidev.taskflow.task.application.command.ChangeTaskDescriptionCommand
import com.danidev.taskflow.task.application.command.CompleteTaskCommand
import com.danidev.taskflow.task.application.command.CreateTaskCommand
import com.danidev.taskflow.task.application.command.DeleteTaskCommand
import com.danidev.taskflow.task.application.command.RenameTaskCommand
import com.danidev.taskflow.task.application.port.input.ChangeTaskDescriptionUseCase
import com.danidev.taskflow.task.application.port.input.CompleteTaskUseCase
import com.danidev.taskflow.task.application.port.input.CreateTaskUseCase
import com.danidev.taskflow.task.application.port.input.DeleteTaskUseCase
import com.danidev.taskflow.task.application.port.input.FindTaskByIdUseCase
import com.danidev.taskflow.task.application.port.input.ListTasksUseCase
import com.danidev.taskflow.task.application.port.input.RenameTaskUseCase
import com.danidev.taskflow.task.application.query.FindTaskByIdQuery
import com.danidev.taskflow.task.application.query.ListTasksQuery
import com.danidev.taskflow.task.application.result.TaskResult
import com.danidev.taskflow.task.domain.TaskStatus
import com.fasterxml.jackson.annotation.JsonProperty
import jakarta.validation.Valid
import jakarta.validation.constraints.NotBlank
import org.springframework.http.HttpStatus.NO_CONTENT
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import java.net.URI
import java.time.Instant
import java.util.UUID
import org.springframework.http.HttpStatus.CREATED

// --------------------------------------------------
// REQUESTS
// --------------------------------------------------

data class CreateRequest(
    @field:NotBlank
    val title: String,

    val description: String? = null,
)

data class RenameRequest(
    @field:NotBlank
    val title: String,
)

data class DescriptionRequest(
    @param:JsonProperty(required = true)
    val description: String?,
)

// --------------------------------------------------
// RESPONSES
// --------------------------------------------------

data class CreatedTask(
    val id: UUID,
)

data class TaskResponse(
    val id: UUID,
    val title: String,
    val description: String?,
    val status: TaskStatus,
    val createdAt: Instant,
)

// --------------------------------------------------
// MAPPER
// --------------------------------------------------

private fun TaskResult.response(): TaskResponse {
    return TaskResponse(
        id = id,
        title = title,
        description = description,
        status = status,
        createdAt = createdAt,
    )
}

// --------------------------------------------------
// CONTROLLER
// --------------------------------------------------

@RestController
@RequestMapping("/api/tasks")
class TaskController(
    private val create: CreateTaskUseCase,
    private val find: FindTaskByIdUseCase,
    private val list: ListTasksUseCase,
    private val rename: RenameTaskUseCase,
    private val describe: ChangeTaskDescriptionUseCase,
    private val complete: CompleteTaskUseCase,
    private val delete: DeleteTaskUseCase,
) {

    // Crear una tarea

    @PostMapping
    @ResponseStatus(CREATED)
    fun create(
        @Valid @RequestBody body: CreateRequest,
    ): ResponseEntity<CreatedTask> {

        val command = CreateTaskCommand(
            title = body.title,
            description = body.description,
        )

        val id = create.execute(command)

        return ResponseEntity
            .created(URI.create("/api/tasks/$id"))
            .body(CreatedTask(id))
    }

    // Listar y filtrar tareas

    @GetMapping
    fun list(
        @RequestParam(
            name = "status",
            required = false,
        )
        status: TaskStatus?,

        @RequestParam(
            name = "page",
            defaultValue = "0",
        )
        page: Int,

        @RequestParam(
            name = "size",
            defaultValue = "20",
        )
        size: Int,

    ): List<TaskResponse> {

        val query = ListTasksQuery(
            status = status,
            page = page,
            size = size,
        )

        return list.execute(query)
            .map { it.response() }
    }

    // Buscar una tarea por identificador

    @GetMapping("/{id}")
    fun find(
        @PathVariable("id") id: UUID,
    ): TaskResponse {

        val query = FindTaskByIdQuery(
            id = id,
        )

        return find.execute(query)
            .response()
    }

    // Renombrar una tarea

    @PatchMapping("/{id}/title")
    @ResponseStatus(NO_CONTENT)
    fun rename(
        @PathVariable("id") id: UUID,
        @Valid @RequestBody body: RenameRequest,
    ) {

        val command = RenameTaskCommand(
            id = id,
            title = body.title,
        )

        rename.execute(command)
    }

    // Modificar o eliminar la descripción

    @PatchMapping("/{id}/description")
    @ResponseStatus(NO_CONTENT)
    fun describe(
        @PathVariable("id") id: UUID,
        @RequestBody body: DescriptionRequest,
    ) {

        val command = ChangeTaskDescriptionCommand(
            id = id,
            description = body.description,
        )

        describe.execute(command)
    }

    // Completar una tarea

    @PatchMapping("/{id}/complete")
    @ResponseStatus(NO_CONTENT)
    fun complete(
        @PathVariable("id") id: UUID,
    ) {

        val command = CompleteTaskCommand(
            id = id,
        )

        complete.execute(command)
    }

    // Eliminar una tarea

    @DeleteMapping("/{id}")
    @ResponseStatus(NO_CONTENT)
    fun delete(
        @PathVariable("id") id: UUID,
    ) {

        val command = DeleteTaskCommand(
            id = id,
        )

        delete.execute(command)
    }
}