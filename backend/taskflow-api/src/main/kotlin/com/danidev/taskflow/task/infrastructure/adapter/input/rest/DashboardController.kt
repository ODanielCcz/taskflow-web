package com.danidev.taskflow.task.infrastructure.adapter.input.rest

import com.danidev.taskflow.task.application.Dashboard
import com.danidev.taskflow.task.application.query.Filter
import org.springdoc.core.annotations.ParameterObject
import org.springframework.web.bind.annotation.*
import java.time.LocalDate

@RestController
@RequestMapping("/api/tasks")
class DashboardController(private val dashboard: Dashboard) {
    @GetMapping("/counters")
    fun counters(@RequestParam day: LocalDate, @ParameterObject @ModelAttribute filter: Filter) =
        dashboard.counters(day, filter)

    @GetMapping("/month")
    fun month(@RequestParam day: LocalDate, @ParameterObject @ModelAttribute filter: Filter) =
        dashboard.month(day, filter)

    @GetMapping("/page")
    fun page(
        @ParameterObject @ModelAttribute filter: Filter,
        @RequestParam(defaultValue = "false") trash: Boolean,
        @RequestParam(required = false) cursor: String?,
    ) = dashboard.page(filter, trash, cursor)

    @GetMapping("/stats")
    fun stats(@ParameterObject @ModelAttribute filter: Filter) = dashboard.stats(filter)

    @GetMapping("/search")
    fun search(@ParameterObject @ModelAttribute filter: Filter) = dashboard.search(filter, trash = false)

    @GetMapping("/trash")
    fun trash(@ParameterObject @ModelAttribute filter: Filter) = dashboard.search(filter, trash = true)
}
