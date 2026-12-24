package com.danidev.taskflow.notification.application

import java.time.Instant

enum class ReminderOutcome {
    ON_TIME, LATE, FAILED, UNKNOWN, PENDING, UNCONFIRMED, DEFERRED, OMITTED, UNMEASURED, CLOCK_SKEW
}

/** Snapshot of a closed 24-hour due-time window. Unresolved age is independent of that window. */
data class ReminderWindow(
    val sampledAt: Instant,
    val counts: Map<ReminderOutcome, Long>,
    val oldestSeconds: Double,
    val delayP95Seconds: Double?,
)
