package com.danidev.taskflow.notification.infrastructure.adapter.input.messaging

import com.danidev.taskflow.notification.domain.*
import tools.jackson.core.JacksonException
import tools.jackson.core.StreamReadFeature
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.nio.charset.CharacterCodingException
import java.time.Instant
import java.time.format.DateTimeParseException
import java.util.UUID

internal object TaskEventJson {
    private val json = JsonMapper.builder()
        .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
        .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
        .build()

    // Never log the body, client-supplied field names, or a parser exception containing the input.
    fun decode(body: ByteArray): TaskMessage? {
        if (body.size !in 1..4096) return null
        return try {
            parse(json.readTree(body.decodeToString(throwOnInvalidSequence = true)))
        } catch (_: CharacterCodingException) {
            null
        } catch (_: JacksonException) {
            null
        } catch (_: IllegalArgumentException) {
            null
        } catch (_: DateTimeParseException) {
            null
        }
    }

    private fun parse(node: JsonNode): TaskMessage {
        require(node.isObject && node.number("schemaVersion") == 1L)
        val id = node.uuid("id")
        val task = node.uuid("taskId")
        val occurred = Instant.parse(node.text("occurredAt"))
        val sequence = node.number("sequence")
        require(sequence > 0)
        // Each variant is closed. All required fields must exist and no extra field is accepted.
        val event = when (node.text("type")) {
            "TASK_COMPLETED" -> {
                require(node.size() == 6)
                TaskCompleted(task)
            }
            "REMINDER_CANCELLED" -> {
                require(node.size() == 7)
                ReminderCancelled(task, node.uuid("reminderId"))
            }
            "REMINDER_SCHEDULED" -> {
                require(node.size() == 8)
                ReminderScheduled(task, node.uuid("reminderId"), Instant.parse(node.text("dueAt")))
            }
            else -> throw IllegalArgumentException("Unsupported task event")
        }
        return TaskMessage(id, occurred, event, 1, sequence)
    }

    private fun JsonNode.number(field: String): Long {
        val value = required(field)
        require(value.isIntegralNumber && value.canConvertToLong())
        return value.asLong()
    }

    private fun JsonNode.text(field: String) = required(field).also { require(it.isString) }.asString()

    private fun JsonNode.uuid(field: String): UUID {
        val value = text(field)
        return UUID.fromString(value).also { require(it.toString().equals(value, ignoreCase = true)) }
    }
}
