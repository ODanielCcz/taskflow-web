package com.danidev.taskflow.task.infrastructure.adapter.input.rest.organization

import com.danidev.taskflow.task.application.organization.tags.Tags
import com.danidev.taskflow.task.domain.TagFields
import io.swagger.v3.oas.annotations.Operation
import io.swagger.v3.oas.annotations.tags.Tag
import org.springframework.http.HttpStatus.CREATED
import org.springframework.http.HttpStatus.NO_CONTENT
import org.springframework.web.bind.annotation.*
import java.util.UUID

@RestController
@RequestMapping("/api")
@Tag(name = ORGANIZATION_TAG)
class TagController(private val tags: Tags) {
    @Operation(summary = "Listar etiquetas propias y las usadas en tareas compartidas visibles")
    @GetMapping("/tags")
    fun tags() = tags.list()

    @Operation(summary = "Crear una etiqueta personal con color hexadecimal")
    @PostMapping("/tags")
    @ResponseStatus(CREATED)
    fun createTag(@RequestBody fields: TagFields) = created("tags", tags.create(fields))

    @Operation(summary = "Renombrar o recolorear una etiqueta propia conservando todas sus asociaciones")
    @PutMapping("/tags/{tag}")
    @ResponseStatus(NO_CONTENT)
    fun updateTag(@PathVariable tag: UUID, @RequestBody fields: TagFields) = tags.update(tag, fields)
}
