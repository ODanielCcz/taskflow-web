package com.danidev.taskflow.task.infrastructure.adapter.input.rest

import com.danidev.taskflow.task.application.Planning
import com.danidev.taskflow.task.application.command.EditTaskCommand
import com.danidev.taskflow.task.application.command.TaskDraft
import com.danidev.taskflow.task.application.port.input.EditTaskUseCase
import com.danidev.taskflow.task.domain.Plan
import com.danidev.taskflow.task.domain.Priority
import com.fasterxml.jackson.annotation.JsonProperty
import org.springframework.http.HttpStatus.CREATED
import org.springframework.http.HttpStatus.NO_CONTENT
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.*
import java.net.URI
import java.time.LocalDate
import java.util.UUID

@RestController
@RequestMapping("/api/tasks")
class PlanningController(private val plans: Planning, private val edits: EditTaskUseCase) {
    class Item(val title: String)
    class Toggle(val done: Boolean)
    class PriorityChange(val priority: Priority, val expectedVersion: Long? = null)
    class DateChange(@param:JsonProperty(required = true) val dueDate: LocalDate?, val expectedVersion: Long)
    class EditRequest(
        val title: String,
        @param:JsonProperty(required = true)
        val description: String?,
        val plan: Plan,
        val expected: TaskDraft? = null,
        val expectedVersion: Long? = null,
    )

    @PutMapping("/{id}")
    @ResponseStatus(NO_CONTENT)
    fun edit(@PathVariable id: UUID, @RequestBody body: EditRequest) {
        val draft = TaskDraft(body.title, body.description, body.plan)
        edits.edit(EditTaskCommand(id, draft, body.expected, body.expectedVersion))
    }

    @PatchMapping("/{id}/priority")
    @ResponseStatus(NO_CONTENT)
    fun prioritize(@PathVariable id: UUID, @RequestBody body: PriorityChange) =
        edits.prioritize(id, body.priority, body.expectedVersion)

    @PatchMapping("/{id}/due-date")
    @ResponseStatus(NO_CONTENT)
    fun reschedule(@PathVariable id: UUID, @RequestBody body: DateChange) =
        edits.reschedule(id, body.dueDate, body.expectedVersion)

    @GetMapping("/{id}/plan")
    fun details(@PathVariable id: UUID) = plans.details(id)

    @PutMapping("/{id}/plan")
    @ResponseStatus(NO_CONTENT)
    fun plan(@PathVariable id: UUID, @RequestBody body: Plan) = edits.plan(id, body)

    @PostMapping("/{id}/subtasks")
    @ResponseStatus(CREATED)
    fun add(@PathVariable id: UUID, @RequestBody item: Item): ResponseEntity<CreatedSubtask> {
        val created = CreatedSubtask(plans.add(id, item.title))
        return ResponseEntity.created(URI.create("/api/tasks/$id/subtasks/${created.id}")).body(created)
    }

    @PatchMapping("/{id}/subtasks/{item}")
    @ResponseStatus(NO_CONTENT)
    fun change(@PathVariable id: UUID, @PathVariable item: UUID, @RequestBody body: Toggle) =
        plans.check(id, item, body.done)

    @DeleteMapping("/{id}/subtasks/{item}")
    @ResponseStatus(NO_CONTENT)
    fun remove(@PathVariable id: UUID, @PathVariable item: UUID) = plans.remove(id, item)

    @PostMapping("/{id}/restore")
    @ResponseStatus(NO_CONTENT)
    fun restore(@PathVariable id: UUID) = plans.restore(id)
}

data class CreatedSubtask(val id: UUID)
