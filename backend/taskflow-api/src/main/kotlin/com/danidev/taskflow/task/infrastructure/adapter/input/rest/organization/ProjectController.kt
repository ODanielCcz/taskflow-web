package com.danidev.taskflow.task.infrastructure.adapter.input.rest.organization

import com.danidev.taskflow.task.application.organization.projects.Projects
import com.danidev.taskflow.task.domain.ProjectFields
import io.swagger.v3.oas.annotations.Operation
import io.swagger.v3.oas.annotations.tags.Tag
import org.springframework.http.HttpStatus.CREATED
import org.springframework.http.HttpStatus.NO_CONTENT
import org.springframework.web.bind.annotation.*
import java.util.UUID

data class ProjectUpdate(val name: String, val color: String, val icon: String, val archived: Boolean)

@RestController
@RequestMapping("/api")
@Tag(name = ORGANIZATION_TAG)
class ProjectController(private val projects: Projects) {
    @Operation(summary = "Listar proyectos propios y compartidos con sus permisos y contadores")
    @GetMapping("/projects")
    fun projects() = projects.list()

    @Operation(summary = "Crear un proyecto personal con nombre único para la cuenta")
    @PostMapping("/projects")
    @ResponseStatus(CREATED)
    fun createProject(@RequestBody fields: ProjectFields) = created("projects", projects.create(fields))

    @Operation(
        summary = "Editar, archivar o restaurar un proyecto propio",
        description = "El archivo conserva las tareas y los miembros e impide nuevas asignaciones e invitaciones.",
    )
    @PutMapping("/projects/{project}")
    @ResponseStatus(NO_CONTENT)
    fun updateProject(@PathVariable project: UUID, @RequestBody body: ProjectUpdate) =
        projects.update(project, ProjectFields(body.name, body.color, body.icon), body.archived)
}
