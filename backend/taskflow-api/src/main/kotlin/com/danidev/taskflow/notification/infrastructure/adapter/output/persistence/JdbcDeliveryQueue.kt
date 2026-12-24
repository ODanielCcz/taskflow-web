package com.danidev.taskflow.notification.infrastructure.adapter.output.persistence

import com.danidev.taskflow.notification.application.port.output.CurrentReminder
import com.danidev.taskflow.notification.application.port.output.DeliveryQueue
import com.danidev.taskflow.notification.application.port.output.StartDelivery
import com.danidev.taskflow.notification.domain.DeliveryDecision
import com.danidev.taskflow.notification.domain.DeliveryState
import com.danidev.taskflow.notification.domain.Reservation
import com.danidev.taskflow.task.api.Receipt
import com.danidev.taskflow.task.api.ReminderReceipts
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.util.UUID

@Repository
@Transactional(propagation = Propagation.REQUIRES_NEW)
class JdbcDeliveryQueue(
    private val db: JdbcTemplate,
    private val receipts: ReminderReceipts,
) : DeliveryQueue {
    override fun recover(): Map<DeliveryState, Int> {
        val uncertain = db.query(
            """UPDATE notification_delivery SET state='UNKNOWN', token=NULL, lease_until=NULL, updated_at=clock_timestamp()
               WHERE reminder_id IN (
                 SELECT reminder_id FROM notification_delivery
                 WHERE state='SENDING' AND lease_until<=statement_timestamp()
                 ORDER BY lease_until LIMIT 50 FOR UPDATE SKIP LOCKED
               ) RETURNING reminder_id""", { r, _ -> r.getObject("reminder_id", UUID::class.java) },
        )
        val expired = db.query(
            """UPDATE notification_delivery SET token=NULL, lease_until=NULL, updated_at=clock_timestamp(),
                   state=CASE WHEN attempts>0 THEN 'FAILED' ELSE 'SKIPPED' END
               WHERE reminder_id IN (
                   SELECT reminder_id FROM notification_delivery
                   WHERE due_at < statement_timestamp()-interval '15 minutes'
                     AND (state IN ('PENDING','RETRY') OR (state='RESERVED' AND lease_until<=statement_timestamp()))
                   ORDER BY due_at LIMIT 500 FOR UPDATE SKIP LOCKED
               ) RETURNING reminder_id,state""",
            { r, _ -> r.getObject("reminder_id", UUID::class.java) to DeliveryState.valueOf(r.getString("state")) },
        )
        val failed = expired.filter { it.second == DeliveryState.FAILED }.map { it.first }
        for (id in uncertain + failed) receipts.resolve(id, Receipt.FAILED)
        return mapOf(
            DeliveryState.UNKNOWN to uncertain.size,
            DeliveryState.FAILED to failed.size,
            DeliveryState.SKIPPED to expired.size - failed.size,
        ).filterValues { it > 0 }
    }

    override fun claim(): Reservation? = db.query(
        """UPDATE notification_delivery
           SET state='RESERVED', token=gen_random_uuid(), lease_until=clock_timestamp()+interval '1 minute',
               updated_at=clock_timestamp()
           WHERE reminder_id=(
             SELECT reminder_id FROM notification_delivery
             WHERE due_at>=statement_timestamp()-interval '15 minutes'
               AND ((state IN ('PENDING','RETRY') AND next_attempt_at<=statement_timestamp())
                  OR (state='RESERVED' AND lease_until<=statement_timestamp()))
             ORDER BY next_attempt_at,reminder_id LIMIT 1 FOR UPDATE SKIP LOCKED
           ) RETURNING reminder_id, token, attempts, due_at""",
        { r, _ ->
            Reservation(
                r.getObject("reminder_id", UUID::class.java), r.getObject("token", UUID::class.java),
                r.getInt("attempts") + 1, r.getTimestamp("due_at").toInstant(),
            )
        },
    ).singleOrNull()

    // The token fences a worker that wakes up after another process took its expired reservation.
    override fun begin(reservation: Reservation, current: CurrentReminder): StartDelivery {
        val locked = db.queryForList(
            """SELECT reminder_id FROM notification_delivery
               WHERE reminder_id=? AND state='RESERVED' AND token=? AND lease_until>clock_timestamp()
               FOR UPDATE""", UUID::class.java, reservation.id, reservation.token,
        )
        if (locked.isEmpty()) return StartDelivery.Withheld(DeliveryState.STALE)
        val claimed = receipts.start(reservation.id, reservation.attempt > 1)
        // Both rows are locked now. Read permissions in a fresh READ COMMITTED snapshot after any wait.
        val content = if (claimed) current.lookup(reservation.id) else null
        if (content == null) return withhold(reservation, claimed)
        db.update(
            """UPDATE notification_delivery SET state='SENDING', attempts=attempts+1,
                   lease_until=clock_timestamp()+interval '2 minutes', updated_at=clock_timestamp()
               WHERE reminder_id=?""", reservation.id,
        )
        return StartDelivery.Ready(content)
    }

    private fun withhold(item: Reservation, claimed: Boolean): StartDelivery.Withheld {
        // A first opt-in can still arrive during the window. Revoking consent stops an existing retry.
        val state = db.queryForObject(
            """UPDATE notification_delivery SET token=NULL, lease_until=NULL, updated_at=clock_timestamp(),
                   next_attempt_at=least(statement_timestamp()+interval '1 minute',due_at+interval '15 minutes'),
                   state=CASE
                       WHEN attempts>0 AND due_at<statement_timestamp()-interval '15 minutes' THEN 'FAILED'
                       WHEN ? AND attempts=0 AND due_at>statement_timestamp()-interval '15 minutes' THEN 'PENDING'
                       ELSE 'SKIPPED' END
               WHERE reminder_id=? RETURNING state""", String::class.java, claimed, item.id,
        )
        if (claimed || item.attempt > 1) {
            receipts.resolve(item.id, if (state == "FAILED") Receipt.FAILED else Receipt.OMITTED)
        }
        val result = if (state == "PENDING") DeliveryState.DEFERRED else DeliveryState.valueOf(requireNotNull(state))
        return StartDelivery.Withheld(result)
    }

    override fun finish(reservation: Reservation, decision: DeliveryDecision): Boolean {
        val applied = db.update(
            """UPDATE notification_delivery SET state=?, token=NULL, lease_until=NULL, updated_at=clock_timestamp(),
                   next_attempt_at=clock_timestamp()+? * interval '1 second'
               WHERE reminder_id=? AND token=? AND state='SENDING'""",
            decision.state.name, decision.delay?.seconds ?: 0L, reservation.id, reservation.token,
        )
        if (applied == 0) return false
        when (decision.state) {
            DeliveryState.SENT -> receipts.resolve(reservation.id, Receipt.SENT)
            DeliveryState.FAILED, DeliveryState.UNKNOWN -> receipts.resolve(reservation.id, Receipt.FAILED)
            DeliveryState.RETRY -> Unit
            else -> error("Invalid SMTP result")
        }
        return true
    }
}
