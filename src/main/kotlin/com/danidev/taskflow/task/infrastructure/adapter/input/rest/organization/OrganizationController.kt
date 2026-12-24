package com.danidev.taskflow.task.infrastructure.adapter.input.rest.organization

import com.danidev.taskflow.task.application.organization.Organization
import com.danidev.taskflow.task.application.organization.OrganizationConflict
import com.danidev.taskflow.task.application.organization.OrganizationMissing
import com.danidev.taskflow.task.domain.InvalidOrganizationValue
import com.danidev.taskflow.task.domain.ProjectFields
import com.danidev.taskflow.task.domain.TagFields
import io.swagger.v3.oas.annotations.Operation
import org.springframework.http.HttpStatus.*
import org.springframework.http.ProblemDetail
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.*
import java.net.URI
import java.util.UUID

data class ProjectUpdate(val name: String, val color: String, val icon: String, val archived: Boolean)
data class OrganizationResource(val id: UUID)

internal fun created(collection: String, id: UUID): ResponseEntity<OrganizationResource> =
    ResponseEntity.created(URI.create("/api/$collection/$id")).body(OrganizationResource(id))

@RestController
@RequestMapping("/api")
class OrganizationController(private val organization: Organization) {
    @Operation(summary = "Listar proyectos propios y compartidos con sus permisos y contadores")
    @GetMapping("/projects")
    fun projects() = organization.projects()

    @Operation(summary = "Crear un proyecto personal con nombre único para la cuenta")
    @PostMapping("/projects")
    @ResponseStatus(CREATED)
    fun createProject(@RequestBody fields: ProjectFields) = created("projects", organization.createProject(fields))

    @Operation(
        summary = "Editar, archivar o restaurar un proyecto propio",
        description = "El archivo conserva las tareas y los miembros e impide nuevas asignaciones e invitaciones.",
    )
    @PutMapping("/projects/{project}")
    @ResponseStatus(NO_CONTENT)
    fun updateProject(@PathVariable project: UUID, @RequestBody body: ProjectUpdate) =
        organization.updateProject(project, ProjectFields(body.name, body.color, body.icon), body.archived)

    @Operation(summary = "Listar etiquetas propias y las usadas en tareas compartidas visibles")
    @GetMapping("/tags")
    fun tags() = organization.tags()

    @Operation(summary = "Crear una etiqueta personal con color hexadecimal")
    @PostMapping("/tags")
    @ResponseStatus(CREATED)
    fun createTag(@RequestBody fields: TagFields) = created("tags", organization.createTag(fields))

    @Operation(summary = "Renombrar o recolorear una etiqueta propia conservando todas sus asociaciones")
    @PutMapping("/tags/{tag}")
    @ResponseStatus(NO_CONTENT)
    fun updateTag(@PathVariable tag: UUID, @RequestBody fields: TagFields) = organization.updateTag(tag, fields)

    @Operation(
        summary = "Consultar la actividad visible por proyecto o tarea",
        description = "Aplica los permisos actuales antes de paginar. Admite entre 1 y 100 entradas por página.",
    )
    @GetMapping("/activity")
    fun activity(
        @RequestParam(required = false) projectId: UUID?,
        @RequestParam(required = false) taskId: UUID?,
        @RequestParam(defaultValue = "0") page: Int,
        @RequestParam(defaultValue = "30") size: Int,
    ) = organization.activity(projectId, taskId, page, size)
}

@RestControllerAdvice(basePackageClasses = [OrganizationController::class])
class OrganizationErrors {
    @ExceptionHandler
    fun invalid(e: InvalidOrganizationValue) = ProblemDetail.forStatusAndDetail(BAD_REQUEST, e.message.orEmpty())

    @ExceptionHandler
    fun missing(e: OrganizationMissing) = ProblemDetail.forStatusAndDetail(NOT_FOUND, e.message.orEmpty())

    @ExceptionHandler
    fun conflict(e: OrganizationConflict) = ProblemDetail.forStatusAndDetail(CONFLICT, e.message.orEmpty())
}
