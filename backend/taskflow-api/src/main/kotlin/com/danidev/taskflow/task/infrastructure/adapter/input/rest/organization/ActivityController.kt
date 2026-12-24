package com.danidev.taskflow.task.infrastructure.adapter.input.rest.organization

import com.danidev.taskflow.task.application.organization.activity.ActivityHistory
import io.swagger.v3.oas.annotations.Operation
import io.swagger.v3.oas.annotations.tags.Tag
import org.springframework.web.bind.annotation.*
import java.util.UUID

@RestController
@RequestMapping("/api")
@Tag(name = ORGANIZATION_TAG)
class ActivityController(private val history: ActivityHistory) {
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
    ) = history.page(projectId, taskId, page, size)
}
