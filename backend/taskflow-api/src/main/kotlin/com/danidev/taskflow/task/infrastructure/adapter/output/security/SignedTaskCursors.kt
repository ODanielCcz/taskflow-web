package com.danidev.taskflow.task.infrastructure.adapter.output.security

import com.danidev.taskflow.task.application.exception.InvalidTaskCursor
import com.danidev.taskflow.task.application.port.output.TaskCursors
import com.danidev.taskflow.task.application.query.PagePosition
import com.danidev.taskflow.task.application.query.TaskPageQuery
import tools.jackson.databind.json.JsonMapper
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.time.Instant
import java.time.LocalDate
import java.util.Base64
import java.util.UUID
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

private const val ALGORITHM = "HmacSHA256"
private const val POSITION_BYTES = 4 * Long.SIZE_BYTES + Int.SIZE_BYTES
private const val SIGNATURE_BYTES = 32

internal class SignedTaskCursors(secret: String) : TaskCursors {
    private val json = JsonMapper()
    private val encoder = Base64.getUrlEncoder().withoutPadding()
    private val decoder = Base64.getUrlDecoder()

    // A purpose-specific key, shared across replicas. Rotation also invalidates outstanding cursors.
    private val key = Mac.getInstance(ALGORITHM).run {
        init(SecretKeySpec(Base64.getDecoder().decode(secret), ALGORITHM))
        SecretKeySpec(doFinal("taskflow/task-page/v1".toByteArray()), ALGORITHM)
    }

    private fun sign(query: TaskPageQuery, position: ByteArray): ByteArray {
        // Cover the complete filter, including future fields. The numeric offset is not a filter.
        val scope = query.copy(filter = query.filter.copy(page = 0))
        return Mac.getInstance(ALGORITHM).run {
            init(key)
            update(json.writeValueAsBytes(scope))
            doFinal(position)
        }
    }

    override fun encode(query: TaskPageQuery, position: PagePosition): String {
        val bytes = ByteBuffer.allocate(POSITION_BYTES)
            .putLong(position.createdAt.epochSecond)
            .putInt(position.createdAt.nano)
            .putLong(position.id.mostSignificantBits)
            .putLong(position.id.leastSignificantBits)
            .putLong(position.dueDate?.toEpochDay() ?: Long.MIN_VALUE)
            .array()
        return encoder.encodeToString(bytes + sign(query, bytes))
    }

    override fun decode(query: TaskPageQuery, cursor: String): PagePosition {
        if (cursor.length !in 1..128) throw InvalidTaskCursor()
        val bytes = try {
            decoder.decode(cursor)
        } catch (_: IllegalArgumentException) {
            throw InvalidTaskCursor()
        }
        if (bytes.size != POSITION_BYTES + SIGNATURE_BYTES || encoder.encodeToString(bytes) != cursor)
            throw InvalidTaskCursor()
        val position = bytes.copyOf(POSITION_BYTES)
        val signature = bytes.copyOfRange(POSITION_BYTES, bytes.size)
        if (!MessageDigest.isEqual(signature, sign(query, position))) throw InvalidTaskCursor()
        return ByteBuffer.wrap(position).run {
            val createdAt = Instant.ofEpochSecond(long, int.toLong())
            val id = UUID(long, long)
            val dueDate = long.takeUnless { it == Long.MIN_VALUE }?.let(LocalDate::ofEpochDay)
            PagePosition(createdAt, id, dueDate)
        }
    }
}
