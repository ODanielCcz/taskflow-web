package com.danidev.taskflow.task.infrastructure.adapter.input.rest

import com.danidev.taskflow.task.application.*
import org.springframework.http.HttpStatus.*
import org.springframework.web.bind.annotation.*
import org.springframework.web.server.ResponseStatusException
import java.util.UUID
import org.springdoc.core.annotations.ParameterObject

@RestController
@RequestMapping("/api/tasks")
class PlanningController(private val plans: Planning, private val dashboard: Dashboard) {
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
        valid((body.tags + listOfNotNull(body.category)).none { '\u0000' in it })
        valid(body.category == null || body.category.trim().length in 1..60)
        valid(body.tags.size <= 20 && body.tags.all { it.trim().length in 1..40 && ',' !in it })
        plans.update(id, body)
    }

    @PostMapping("/{id}/subtasks")
    @ResponseStatus(CREATED)
    fun add(@PathVariable id: UUID, @RequestBody item: Item): Map<String, UUID> {
        valid('\u0000' !in item.title && item.title.trim().length in 1..150)
        return mapOf("id" to plans.add(id, item.title))
    }

    @PatchMapping("/{id}/subtasks/{item}")
    @ResponseStatus(NO_CONTENT)
    fun change(@PathVariable id: UUID, @PathVariable item: UUID, @RequestBody body: Toggle) =
        plans.change(id, item, body.done)

    @DeleteMapping("/{id}/subtasks/{item}")
    @ResponseStatus(NO_CONTENT)
    fun remove(@PathVariable id: UUID, @PathVariable item: UUID) = plans.change(id, item, null)

    @GetMapping("/counters")
    fun counters(@RequestParam day: java.time.LocalDate) = dashboard.counters(day)

    @GetMapping("/month")
    fun month(@RequestParam day: java.time.LocalDate, @ParameterObject @ModelAttribute filter: Filter): Map<String, Long> {
        validate(filter)
        return dashboard.month(day, filter)
    }

    @GetMapping("/page")
    fun page(@ParameterObject @ModelAttribute filter: Filter, @RequestParam(defaultValue = "false") trash: Boolean): TaskPage {
        validate(filter)
        return dashboard.page(filter, trash)
    }

    private fun validate(filter: Filter) {
        valid(listOfNotNull(filter.q, filter.tag, filter.category).none { '\u0000' in it })
        valid(filter.size in 1..100 && filter.page >= 0 && filter.q.length <= 250)
        valid(listOfNotNull(filter.agenda, filter.after, filter.on).size <= 1)
    }

    @GetMapping("/stats")
    fun stats() = plans.stats()

    @GetMapping("/search", "/trash")
    fun search(@ParameterObject @ModelAttribute filter: Filter, request: jakarta.servlet.http.HttpServletRequest): List<Map<String, Any?>> {
        validate(filter)
        return plans.search(filter, request.servletPath.endsWith("/trash"))
    }

    @PostMapping("/{id}/restore")
    @ResponseStatus(NO_CONTENT)
    fun restore(@PathVariable id: UUID) = plans.restore(id)
}
