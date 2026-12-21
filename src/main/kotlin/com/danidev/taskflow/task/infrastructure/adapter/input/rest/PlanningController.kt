package com.danidev.taskflow.task.infrastructure.adapter.input.rest

import com.danidev.taskflow.task.application.*
import org.springframework.http.HttpStatus.*
import org.springframework.web.bind.annotation.*
import org.springframework.web.server.ResponseStatusException
import java.util.UUID

@RestController
@RequestMapping("/api/tasks")
class PlanningController(private val plans: Planning) {
    class Item(val title: String)
    class Toggle(val done: Boolean)

    private fun valid(ok: Boolean) {
        if (!ok) throw ResponseStatusException(BAD_REQUEST)
    }

    @GetMapping("/{id}/plan")
    fun details(@PathVariable id: UUID) = plans.details(id)

    @PutMapping("/{id}/plan")
    @ResponseStatus(NO_CONTENT)
    fun plan(@PathVariable id: UUID, @RequestBody body: Plan) {
        valid(body.category == null || body.category.trim().length in 1..60)
        valid(body.tags.size <= 20 && body.tags.all { it.trim().length in 1..40 && ',' !in it })
        plans.update(id, body)
    }

    @PostMapping("/{id}/subtasks")
    @ResponseStatus(CREATED)
    fun add(@PathVariable id: UUID, @RequestBody item: Item): Map<String, UUID> {
        valid(item.title.trim().length in 1..150)
        return mapOf("id" to plans.add(id, item.title))
    }

    @PatchMapping("/{id}/subtasks/{item}")
    @ResponseStatus(NO_CONTENT)
    fun change(@PathVariable id: UUID, @PathVariable item: UUID, @RequestBody body: Toggle) =
        plans.change(id, item, body.done)

    @DeleteMapping("/{id}/subtasks/{item}")
    @ResponseStatus(NO_CONTENT)
    fun remove(@PathVariable id: UUID, @PathVariable item: UUID) = plans.change(id, item, null)

    @GetMapping("/stats")
    fun stats() = plans.stats()

    @GetMapping("/search", "/trash")
    fun search(@ModelAttribute filter: Filter, request: jakarta.servlet.http.HttpServletRequest): List<Map<String, Any?>> {
        valid(filter.size in 1..100 && filter.page >= 0 && filter.q.length <= 250)
        return plans.search(filter, request.servletPath.endsWith("/trash"))
    }

    @PostMapping("/{id}/restore")
    @ResponseStatus(NO_CONTENT)
    fun restore(@PathVariable id: UUID) = plans.restore(id)
}
