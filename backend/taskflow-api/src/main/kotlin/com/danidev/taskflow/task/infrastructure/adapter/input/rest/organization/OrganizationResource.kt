package com.danidev.taskflow.task.infrastructure.adapter.input.rest.organization

import org.springframework.http.ResponseEntity
import java.net.URI
import java.util.UUID

// Conservar el grupo OpenAPI de los clientes existentes.
internal const val ORGANIZATION_TAG = "organization-controller"

data class OrganizationResource(val id: UUID)

internal fun created(collection: String, id: UUID): ResponseEntity<OrganizationResource> =
    ResponseEntity.created(URI.create("/api/$collection/$id")).body(OrganizationResource(id))
