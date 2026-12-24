package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.api.DeliveryRequest
import com.danidev.taskflow.task.api.Receipt
import com.danidev.taskflow.task.api.ReminderReceipts
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.util.UUID

@Repository
@Transactional(isolation = Isolation.READ_COMMITTED, timeout = 3)
class JdbcReminderReceipts(private val db: JdbcTemplate) : ReminderReceipts {
    private companion object {
        const val OPEN = """NOT email_finalized AND (
            (email_status IS NULL AND email_delivery_id IS NULL) OR
            (email_status='CLAIMED' AND email_delivery_id=?)
        )"""
    }

    override fun <T : Any> withOpenDelivery(request: DeliveryRequest, check: () -> T): T? {
        val due = db.query(
            "SELECT remind_at FROM task_reminders WHERE id=? AND task_id=? AND $OPEN FOR UPDATE",
            { row, _ -> row.getTimestamp("remind_at").toInstant() },
            request.reminderId, request.taskId, request.deliveryId,
        ).singleOrNull()
        // Compare the exact instant before JDBC can round nanoseconds to PostgreSQL precision.
        if (due != request.dueAt) return null
        // Subsequent reads use fresh snapshots after any wait for the row lock.
        return check()
    }

    @Transactional(propagation = Propagation.MANDATORY)
    override fun claim(request: DeliveryRequest) = db.update(
        """UPDATE task_reminders SET email_status='CLAIMED', email_delivery_id=?
           WHERE id=? AND $OPEN AND remind_at BETWEEN clock_timestamp()-interval '15 minutes' AND clock_timestamp()""",
        request.deliveryId, request.reminderId, request.deliveryId,
    ) == 1

    override fun resolve(reminderId: UUID, deliveryId: UUID, result: Receipt) {
        val omitted = result == Receipt.OMITTED
        // An unbound omission cannot cancel a live reminder based on an obsolete event.
        db.update(
            """UPDATE task_reminders SET email_status=?, email_delivery_id=?, email_finalized=true
               WHERE id=? AND NOT email_finalized AND (
                   (email_status='CLAIMED' AND email_delivery_id=?) OR
                   (? AND email_status IS NULL AND email_delivery_id IS NULL
                      AND remind_at < clock_timestamp()-interval '15 minutes')
               )""",
            result.name.takeUnless { omitted }, deliveryId, reminderId, deliveryId, omitted,
        )
    }
}
