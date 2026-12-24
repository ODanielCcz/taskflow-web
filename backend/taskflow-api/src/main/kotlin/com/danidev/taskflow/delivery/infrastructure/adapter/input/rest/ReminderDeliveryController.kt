package com.danidev.taskflow.delivery.infrastructure.adapter.input.rest

import com.danidev.taskflow.delivery.application.Authorization
import com.danidev.taskflow.delivery.application.ReminderDelivery
import com.danidev.taskflow.task.api.DeliveryRequest
import com.danidev.taskflow.task.api.Receipt
import com.fasterxml.jackson.annotation.JsonInclude
import io.swagger.v3.oas.annotations.Hidden
import org.springframework.dao.DataAccessException
import org.springframework.http.MediaType.APPLICATION_JSON_VALUE
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.transaction.TransactionException
import org.springframework.web.bind.annotation.*
import java.time.Instant
import java.util.UUID

@Hidden
@RestController
@RequestMapping("/internal/v1/reminders/{id}", consumes = [APPLICATION_JSON_VALUE])
class ReminderDeliveryController(private val delivery: ReminderDelivery) {
    class Authorize(val taskId: UUID, val dueAt: Instant, val deliveryId: UUID)
    class Result(val deliveryId: UUID, val result: String)

    @JsonInclude(JsonInclude.Include.NON_NULL)
    class Decision(val decision: String, val address: String? = null, val title: String? = null)

    @PostMapping("/authorize", produces = [APPLICATION_JSON_VALUE])
    fun authorize(@PathVariable id: UUID, @RequestBody body: Authorize): Decision {
        val request = DeliveryRequest(id, body.taskId, body.dueAt, body.deliveryId)
        return when (val result = delivery.authorize(request)) {
            Authorization.Stop -> Decision("STOP")
            Authorization.Defer -> Decision("DEFER")
            is Authorization.Ready -> Decision("READY", result.address, result.title)
        }
    }

    @PutMapping("/receipt")
    fun receipt(@PathVariable id: UUID, @RequestBody body: Result): ResponseEntity<Void> {
        val result = Receipt.entries.firstOrNull { it.name == body.result } ?: return malformed()
        delivery.record(id, body.deliveryId, result)
        return ResponseEntity.noContent().build()
    }

    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun malformed(): ResponseEntity<Void> = ResponseEntity.badRequest().build()

    @ExceptionHandler(DataAccessException::class, TransactionException::class)
    fun unavailable(): ResponseEntity<Void> = ResponseEntity.status(503).build()
}
