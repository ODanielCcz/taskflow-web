package com.danidev.taskflow.task.infrastructure.adapter.input.rest.organization

import com.danidev.taskflow.task.application.organization.collaboration.Collaboration
import com.danidev.taskflow.task.domain.ProjectRole
import io.swagger.v3.oas.annotations.Operation
import org.springframework.http.HttpStatus.CREATED
import org.springframework.http.HttpStatus.NO_CONTENT
import org.springframework.web.bind.annotation.*
import java.util.UUID

class InviteRequest(val email: String, val role: ProjectRole)
class GrantRequest(val role: ProjectRole)

@RestController
@RequestMapping("/api")
class CollaborationController(private val collaboration: Collaboration) {
    @Operation(summary = "Consultar los nombres y permisos de los miembros del proyecto")
    @GetMapping("/projects/{project}/members")
    fun members(@PathVariable project: UUID) = collaboration.members(project)

    @Operation(summary = "Asignar el permiso EDITOR o VIEWER a un miembro de un proyecto propio")
    @PutMapping("/projects/{project}/members/{member}")
    @ResponseStatus(NO_CONTENT)
    fun grant(@PathVariable project: UUID, @PathVariable member: UUID, @RequestBody body: GrantRequest) =
        collaboration.grant(project, member, body.role)

    @Operation(summary = "Retirar un permiso como propietario o abandonar el proyecto con el ID propio")
    @DeleteMapping("/projects/{project}/members/{member}")
    @ResponseStatus(NO_CONTENT)
    fun remove(@PathVariable project: UUID, @PathVariable member: UUID) = collaboration.remove(project, member)

    @Operation(summary = "Listar las invitaciones pendientes de un proyecto propio")
    @GetMapping("/projects/{project}/invitations")
    fun sent(@PathVariable project: UUID) = collaboration.sent(project)

    @Operation(
        summary = "Invitar a colaborar en un proyecto propio con permiso EDITOR o VIEWER",
        description = "La invitación aparece en TaskFlow al verificar ese correo y caduca a los 14 días.",
    )
    @PostMapping("/projects/{project}/invitations")
    @ResponseStatus(CREATED)
    fun invite(@PathVariable project: UUID, @RequestBody body: InviteRequest) =
        created("invitations", collaboration.invite(project, body.email, body.role))

    @Operation(summary = "Consultar invitaciones vigentes recibidas en el correo verificado")
    @GetMapping("/invitations")
    fun received() = collaboration.received()

    @Operation(summary = "Aceptar una invitación como destinatario verificado")
    @PostMapping("/invitations/{invitation}/accept")
    @ResponseStatus(NO_CONTENT)
    fun accept(@PathVariable invitation: UUID) = collaboration.accept(invitation)

    @Operation(summary = "Cancelar una invitación enviada o rechazar una recibida")
    @DeleteMapping("/invitations/{invitation}")
    @ResponseStatus(NO_CONTENT)
    fun withdraw(@PathVariable invitation: UUID) = collaboration.withdraw(invitation)
}
