package com.danidev.taskflow.notification.infrastructure.adapter.output.persistence

import com.danidev.taskflow.notification.application.ReceiptOutcome
import com.danidev.taskflow.notification.application.port.output.*
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
class JdbcReceiptOutbox(private val db: JdbcTemplate) : ReceiptOutbox {
    override fun claim() = db.query(
        """UPDATE notification_receipt_outbox SET token=gen_random_uuid(), available_at=clock_timestamp()+interval '1 minute'
           WHERE reminder_id=(
              SELECT reminder_id FROM notification_receipt_outbox
              WHERE failed_at IS NULL AND available_at<=statement_timestamp()
              ORDER BY available_at,reminder_id LIMIT 1 FOR UPDATE SKIP LOCKED
           ) RETURNING reminder_id, delivery_id, result, token,
               (SELECT d.trace_parent FROM notification_delivery d
                WHERE d.reminder_id=notification_receipt_outbox.reminder_id) AS trace_parent""",
        { r, _ ->
            val receipt = Receipt(
                r.getObject("reminder_id", UUID::class.java), r.getObject("delivery_id", UUID::class.java),
                ReceiptResult.valueOf(r.getString("result")), r.getString("trace_parent"),
            )
            PendingReceipt(receipt, r.getObject("token", UUID::class.java))
        },
    ).singleOrNull()

    override fun complete(item: PendingReceipt, outcome: ReceiptOutcome): Boolean {
        val id = item.receipt.reminderId
        if (outcome == ReceiptOutcome.ACCEPTED) {
            return db.update("DELETE FROM notification_receipt_outbox WHERE reminder_id=? AND token=?", id, item.token) == 1
        }
        return db.update(
            """UPDATE notification_receipt_outbox SET token=NULL,attempts=attempts+1,
                   available_at=clock_timestamp() +
                       CASE attempts WHEN 0 THEN 5 WHEN 1 THEN 30 WHEN 2 THEN 120 ELSE 600 END * interval '1 second',
                   failed_at=CASE WHEN ? THEN clock_timestamp() END
               WHERE reminder_id=? AND token=?""",
            outcome == ReceiptOutcome.REJECTED, id, item.token,
        ) == 1
    }
}
