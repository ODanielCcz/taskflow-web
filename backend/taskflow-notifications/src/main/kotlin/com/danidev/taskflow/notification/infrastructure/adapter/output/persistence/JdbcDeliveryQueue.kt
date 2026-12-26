package com.danidev.taskflow.notification.infrastructure.adapter.output.persistence

import com.danidev.taskflow.notification.application.port.output.DeliveryClaim
import com.danidev.taskflow.transport.telemetry.Telemetry
import com.danidev.taskflow.notification.application.port.output.DeliveryHold
import com.danidev.taskflow.notification.application.port.output.DeliveryQueue
import com.danidev.taskflow.notification.domain.DeliveryDecision
import com.danidev.taskflow.notification.domain.DeliveryState
import com.danidev.taskflow.notification.domain.Reservation
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.sql.Timestamp
import java.time.Instant
import java.util.UUID

@Repository
@Transactional(propagation = Propagation.REQUIRES_NEW)
class JdbcDeliveryQueue(private val db: JdbcTemplate) : DeliveryQueue {
    override fun recover(): Map<DeliveryState, Int> {
        val uncertain = db.update(
            """UPDATE notification_delivery SET state='UNKNOWN', token=NULL, lease_until=NULL, updated_at=clock_timestamp()
               WHERE reminder_id IN (
                 SELECT reminder_id FROM notification_delivery
                 WHERE state='SENDING' AND lease_until<=statement_timestamp()
                 ORDER BY lease_until LIMIT 50 FOR UPDATE SKIP LOCKED
               )""",
        )
        val expired = db.query(
            """UPDATE notification_delivery SET token=NULL, lease_until=NULL, updated_at=clock_timestamp(),
                   state=CASE WHEN attempts>0 THEN 'FAILED' ELSE 'SKIPPED' END
               WHERE reminder_id IN (
                   SELECT reminder_id FROM notification_delivery
                   WHERE due_at < statement_timestamp()-interval '15 minutes'
                     AND (state IN ('PENDING','RETRY') OR (state='RESERVED' AND lease_until<=statement_timestamp()))
                   ORDER BY due_at LIMIT 500 FOR UPDATE SKIP LOCKED
               ) RETURNING state""",
            { r, _ -> DeliveryState.valueOf(r.getString("state")) },
        )
        val failed = expired.count { it == DeliveryState.FAILED }
        return mapOf(
            DeliveryState.UNKNOWN to uncertain,
            DeliveryState.FAILED to failed,
            DeliveryState.SKIPPED to expired.size - failed,
        ).filterValues { it > 0 }
    }

    // Each branch can use its own partial index. Compare the oldest unlocked candidate from each.
    override fun claim(): DeliveryClaim? = db.query(
        """WITH ready AS (
               SELECT reminder_id, next_attempt_at FROM notification_delivery
               WHERE state IN ('PENDING','RETRY') AND next_attempt_at<=statement_timestamp()
                 AND due_at>=statement_timestamp()-interval '15 minutes'
               ORDER BY next_attempt_at, reminder_id LIMIT 1 FOR UPDATE SKIP LOCKED
           ), abandoned AS (
               SELECT reminder_id, next_attempt_at FROM notification_delivery
               WHERE state='RESERVED' AND lease_until<=statement_timestamp()
                 AND due_at>=statement_timestamp()-interval '15 minutes'
               ORDER BY next_attempt_at, reminder_id LIMIT 1 FOR UPDATE SKIP LOCKED
           )
           UPDATE notification_delivery
           SET state='RESERVED', authorization_started=true, token=gen_random_uuid(), lease_until=clock_timestamp()+interval '1 minute',
               updated_at=clock_timestamp()
           WHERE reminder_id=(
               SELECT reminder_id FROM (
                   SELECT reminder_id, next_attempt_at FROM ready
                   UNION ALL
                   SELECT reminder_id, next_attempt_at FROM abandoned
               ) eligible ORDER BY next_attempt_at, reminder_id LIMIT 1
           ) RETURNING reminder_id, token, attempts, due_at, task_id, delivery_id, trace_parent""",
        { r, _ ->
            val reservation = Reservation(
                r.getObject("reminder_id", UUID::class.java), r.getObject("token", UUID::class.java),
                r.getInt("attempts") + 1, r.getTimestamp("due_at").toInstant(),
                r.getObject("task_id", UUID::class.java), r.getObject("delivery_id", UUID::class.java),
            )
            DeliveryClaim(reservation, r.getString("trace_parent"))
        },
    ).singleOrNull()

    // A delayed authorization cannot overtake a cancellation or a newer worker.
    override fun begin(reservation: Reservation) = db.update(
        """UPDATE notification_delivery SET state='SENDING', attempts=attempts+1, permission_deferred=false,
               trace_parent=coalesce(?,trace_parent),
               lease_until=clock_timestamp()+interval '2 minutes', updated_at=clock_timestamp()
           WHERE reminder_id=? AND token=? AND state='RESERVED' AND lease_until>clock_timestamp()
             AND due_at BETWEEN clock_timestamp()-interval '15 minutes' AND clock_timestamp()""",
        Telemetry.currentParent(), reservation.id, reservation.token,
    ) == 1

    override fun withhold(reservation: Reservation, decision: DeliveryHold): DeliveryState {
        // Use the database clock and token in the same statement that releases the reservation.
        val state = db.queryForList(
            """UPDATE notification_delivery SET token=NULL, lease_until=NULL, updated_at=clock_timestamp(),
                   trace_parent=coalesce(?,trace_parent), permission_deferred=coalesce(?,permission_deferred),
                   next_attempt_at=least(statement_timestamp()+? * interval '1 second',due_at+interval '15 minutes'),
                   state=CASE
                       WHEN due_at<=statement_timestamp()-interval '15 minutes'
                           THEN CASE WHEN attempts>0 THEN 'FAILED' ELSE 'SKIPPED' END
                       WHEN ? THEN 'SKIPPED'
                       WHEN attempts>0 THEN 'RETRY'
                       ELSE 'PENDING' END
               WHERE reminder_id=? AND token=? AND state='RESERVED' RETURNING state""",
            String::class.java, Telemetry.currentParent(), decision.permissionDeferred,
            decision.retryAfter?.seconds ?: 0L, decision.retryAfter == null, reservation.id, reservation.token,
        ).singleOrNull() ?: return DeliveryState.STALE
        return when (state) {
            "PENDING", "RETRY" -> decision.result
            else -> DeliveryState.valueOf(state)
        }
    }

    override fun finish(reservation: Reservation, decision: DeliveryDecision, smtpAcceptedAt: Instant?): Boolean {
        require((decision.state == DeliveryState.SENT) == (smtpAcceptedAt != null))
        return db.update(
            """UPDATE notification_delivery SET state=?, smtp_accepted_at=?, token=NULL, lease_until=NULL,
                   updated_at=clock_timestamp(), next_attempt_at=clock_timestamp()+? * interval '1 second'
               WHERE reminder_id=? AND token=? AND state='SENDING'""",
            decision.state.name, smtpAcceptedAt?.let(Timestamp::from), decision.delay?.seconds ?: 0L,
            reservation.id, reservation.token,
        ) == 1
    }
}
