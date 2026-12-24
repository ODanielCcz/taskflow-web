package com.danidev.taskflow.notification.infrastructure.adapter.output.persistence

import com.danidev.taskflow.notification.application.ReminderOutcome
import com.danidev.taskflow.notification.application.ReminderWindow
import org.springframework.jdbc.core.JdbcTemplate

// One PostgreSQL snapshot across replicas and attempts. Do not reconstruct SMTP time from a later receipt.
internal fun JdbcTemplate.readReminderWindow(allowanceSeconds: Long): ReminderWindow = query(
    """WITH bounds AS (
           SELECT now() - ? * interval '1 second' AS cutoff, ? * interval '1 second' AS allowance
       ), classified AS (
           SELECT CASE
               WHEN state IN ('CANCELLED','SKIPPED') THEN 'omitted'
               WHEN state IN ('FAILED','UNKNOWN') THEN lower(state)
               WHEN state <> 'SENT' AND attempts>0 THEN 'pending'
               WHEN state <> 'SENT' AND permission_deferred THEN 'deferred'
               WHEN state <> 'SENT' THEN 'unconfirmed'
               WHEN smtp_accepted_at IS NULL THEN 'unmeasured'
               WHEN smtp_accepted_at < due_at THEN 'clock_skew'
               WHEN smtp_accepted_at <= due_at + allowance THEN 'on_time'
               ELSE 'late'
           END AS outcome, extract(epoch FROM smtp_accepted_at - due_at) AS seconds
           FROM notification_delivery CROSS JOIN bounds
           WHERE due_at > cutoff - interval '24 hours' AND due_at <= cutoff
       )
       SELECT now() AS sampled_at,
              ${ReminderOutcome.entries.joinToString { "count(*) FILTER (WHERE outcome='${it.name.lowercase()}') AS ${it.name.lowercase()}" }},
              percentile_cont(0.95) WITHIN GROUP (ORDER BY seconds)
                  FILTER (WHERE seconds >= 0) AS delay_p95,
              coalesce((SELECT extract(epoch FROM now()-min(due_at)) FROM notification_delivery
                  WHERE state IN ('PENDING','RESERVED','SENDING','RETRY')
                    AND NOT permission_deferred AND due_at <= now()), 0) AS oldest
       FROM classified""",
    { row, _ ->
        ReminderWindow(
            row.getTimestamp("sampled_at").toInstant(),
            ReminderOutcome.entries.associateWith { row.getLong(it.name.lowercase()) },
            row.getDouble("oldest"),
            row.getDouble("delay_p95").takeUnless { row.wasNull() },
        )
    },
    allowanceSeconds, allowanceSeconds,
).single()
