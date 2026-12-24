package com.danidev.taskflow.notification.infrastructure.adapter.input.messaging

import com.danidev.taskflow.notification.domain.*
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import java.time.Instant
import java.util.UUID

class TaskEventJsonTest {
    private val id = UUID.randomUUID()
    private val task = UUID.randomUUID()
    private val reminder = UUID.randomUUID()
    private val instant = Instant.parse("2030-05-23T10:30:00.123456Z")
    private val due = Instant.parse("2030-05-23T11:00:00Z")
    private val common = """"id":"$id","schemaVersion":1,"sequence":17,"taskId":"$task","occurredAt":"$instant""""
    private val completed = """{$common,"type":"TASK_COMPLETED"}"""
    private val scheduled = """{$common,"type":"REMINDER_SCHEDULED","reminderId":"$reminder","dueAt":"$due"}"""
    private val cancelled = """{$common,"type":"REMINDER_CANCELLED","reminderId":"$reminder"}"""

    @Test
    fun `a v1 message preserves the stable id sequence and exact time of each fact`() {
        for ((body, event) in listOf(
            completed to TaskCompleted(task),
            scheduled to ReminderScheduled(task, reminder, due),
            cancelled to ReminderCancelled(task, reminder),
        )) {
            assertEquals(TaskMessage(id, instant, event, 1, 17), TaskEventJson.decode(body.toByteArray()))
        }
        val large = completed.replace("17,", "9223372036854775807,")
        assertEquals(Long.MAX_VALUE, TaskEventJson.decode(large.toByteArray())?.sequence)
    }

    @Test
    fun `unknown versions additional personal data malformed or ambiguous fields never reach the application`() {
        for (invalid in listOf(
            "", "{}", "null", "[]", "{", "$scheduled {}", " ".repeat(4097) + scheduled,
            completed.replace("TASK_COMPLETED", "TASK_OPENED"),
            completed.replace("schemaVersion\":1", "schemaVersion\":2"),
            completed.replace("schemaVersion\":1", "schemaVersion\":\"1\""),
            completed.replace("17,", "9223372036854775808,"),
            completed.replace("17,", "0,"), completed.replace("17,", "-1,"),
            completed.replace("17,", "17.5,"), completed.replace("17,", "\"17\","),
            completed.replace("$id", "1-2-3-4-5"), completed.replace("$task", "invalid"),
            completed.replace("$instant", "2030-05-23"),
            scheduled.replace("$due", "tomorrow"), scheduled.replace("\"$due\"", "null"),
            scheduled.replace("$reminder", "42"), scheduled.replace("REMINDER_SCHEDULED", "REMINDER_CANCELLED"),
            cancelled.replace("REMINDER_CANCELLED", "TASK_COMPLETED"),
            cancelled.replace("REMINDER_CANCELLED", "REMINDER_SCHEDULED"),
            completed.replace("TASK_COMPLETED", "REMINDER_CANCELLED"),
            completed.replace("{", """{"id":"$id","""),
            completed.replace("{", """{"title":"private","""),
        )) {
            assertNull(TaskEventJson.decode(invalid.toByteArray()), invalid.take(200))
        }
        assertNull(TaskEventJson.decode(byteArrayOf(0xc3.toByte(), 0x28)))
    }
}
