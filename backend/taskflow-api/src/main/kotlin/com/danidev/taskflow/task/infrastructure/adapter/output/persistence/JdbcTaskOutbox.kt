package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.shared.application.QueueDepth
import com.danidev.taskflow.shared.application.port.output.ExpiredRecords
import com.danidev.taskflow.shared.application.port.output.QueueDepthSource
import com.danidev.taskflow.task.api.event.ReminderCancelled
import com.danidev.taskflow.task.api.event.ReminderScheduled
import com.danidev.taskflow.task.api.event.TaskCompleted
import com.danidev.taskflow.task.api.event.TaskMessage
import com.danidev.taskflow.task.application.port.output.Publication
import com.danidev.taskflow.task.application.port.output.TaskOutbox
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import java.sql.ResultSet
import java.time.Duration
import java.util.UUID

@Repository
class JdbcTaskOutbox(private val db: JdbcTemplate) : TaskOutbox, ExpiredRecords, QueueDepthSource {
    // A locked or deferred message blocks only later events belonging to the same task.
    override fun claim(): Publication? = db.query(
        """UPDATE task_event_outbox SET token=gen_random_uuid(), available_at=clock_timestamp()+interval '1 minute'
           WHERE id=(
             SELECT e.id FROM task_event_outbox e
             WHERE e.published_at IS NULL AND e.failed_at IS NULL AND e.available_at<=statement_timestamp()
               AND NOT EXISTS (
                 SELECT 1 FROM task_event_outbox prior WHERE prior.task_id=e.task_id AND prior.id<e.id
                   AND prior.published_at IS NULL AND prior.failed_at IS NULL
               )
             ORDER BY e.available_at,e.id LIMIT 1 FOR UPDATE OF e SKIP LOCKED
           ) RETURNING *""",
        { row, _ -> Publication(message(row), row.uuid("token"), row.getInt("attempts") + 1) },
    ).singleOrNull()

    override fun acknowledge(publication: Publication) = db.update(
        """UPDATE task_event_outbox SET published_at=clock_timestamp(), attempts=attempts+1, token=NULL
           WHERE event_id=? AND token=?""", publication.message.id, publication.token,
    ) == 1

    override fun fail(publication: Publication, retryIn: Duration?) = db.update(
        """UPDATE task_event_outbox SET token=NULL, attempts=attempts+1,
               available_at=clock_timestamp()+? * interval '1 millisecond',
               failed_at=CASE WHEN ? THEN clock_timestamp() END
           WHERE event_id=? AND token=?""",
        retryIn?.toMillis() ?: 0L, retryIn == null, publication.message.id, publication.token,
    ) == 1

    override fun depths() = db.query(
        """SELECT count(*) FILTER (WHERE failed_at IS NULL AND available_at<=now()) AS ready,
                  count(*) FILTER (WHERE failed_at IS NOT NULL) AS failed
           FROM task_event_outbox WHERE published_at IS NULL""",
        { row, _ ->
            listOf(QueueDepth("outbox", "ready", row.getLong("ready")), QueueDepth("outbox", "failed", row.getLong("failed")))
        },
    ).single()

    override fun purgeExpired() {
        db.update("DELETE FROM task_event_outbox WHERE published_at < now() - interval '7 days'")
    }

    private fun ResultSet.uuid(name: String): UUID = getObject(name, UUID::class.java)

    private fun message(row: ResultSet): TaskMessage {
        val task = row.uuid("task_id")
        val event = when (row.getString("kind")) {
            "REMINDER_SCHEDULED" -> ReminderScheduled(task, row.uuid("reminder_id"), row.getTimestamp("due_at").toInstant())
            "REMINDER_CANCELLED" -> ReminderCancelled(task, row.uuid("reminder_id"))
            "TASK_COMPLETED" -> TaskCompleted(task)
            else -> error("Unsupported task event")
        }
        return TaskMessage(
            row.uuid("event_id"), row.getTimestamp("occurred_at").toInstant(), event,
            row.getInt("schema_version"), row.getLong("id"), row.getString("trace_parent"),
        )
    }
}
