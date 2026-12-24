package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.api.Receipt
import com.danidev.taskflow.task.api.ReminderReceipts
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
class JdbcReminderReceipts(private val db: JdbcTemplate) : ReminderReceipts {
    override fun start(reminderId: UUID, retry: Boolean) = db.update(
        """UPDATE task_reminders SET email_status='CLAIMED'
           WHERE id=? AND email_status IS NOT DISTINCT FROM CAST(? AS text)
             AND remind_at BETWEEN statement_timestamp()-interval '15 minutes' AND statement_timestamp()""",
        reminderId, if (retry) "CLAIMED" else null,
    ) == 1

    override fun resolve(reminderId: UUID, result: Receipt) {
        // A replacement belongs to a different id. Never write the old result into it.
        db.update(
            "UPDATE task_reminders SET email_status=? WHERE id=? AND email_status='CLAIMED'",
            result.name.takeUnless { result == Receipt.OMITTED }, reminderId,
        )
    }
}
